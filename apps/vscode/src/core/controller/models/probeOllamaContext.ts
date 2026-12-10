import { ProbeOllamaContextRequest, ProbeOllamaContextResponse } from "@shared/proto/cline/models"
import axios from "axios"
import { parseProviderId } from "@/sdk/model-catalog/provider-id"
import { Controller } from ".."
import { findMatchingOllamaModel, getOllamaAxiosSettings, isOllamaMemoryOrCapacityError, normalizeOllamaUrl } from "./ollamaUtils"

interface OllamaPsModel {
	name?: string
	model?: string
	size?: number
	size_vram?: number
	context_length?: number
}

// ~512-token prompt so llama.cpp allocates and executes a full num_batch=512 prefill
// compute graph during probing rather than a 1-token forward pass that hides peak VRAM usage.
const PROBE_BATCH_PROMPT = "The quick brown fox jumps over the lazy dog. ".repeat(48).trim()

/**
 * Tests if a specified context window fits 100% on the GPU for an Ollama model.
 * Issues an /api/generate probe request exercising a full num_batch=512 prefill with
 * options: { num_ctx, num_predict: 1, num_batch: 512, ...num_gpu }, then inspects /api/ps
 * to verify both size_vram >= size (100% GPU offload) and that context_length honored num_ctx.
 *
 * @param controller The controller instance
 * @param request ProbeOllamaContextRequest containing baseUrl, modelName, and contextWindow
 * @returns ProbeOllamaContextResponse with fitsOnGpu, gpuPercent, sizeVram, size, and optional error
 */
export async function probeOllamaContext(
	controller: Controller,
	request: ProbeOllamaContextRequest,
): Promise<ProbeOllamaContextResponse> {
	try {
		let baseUrl = request.baseUrl?.trim()
		const modelName = request.modelName?.trim()
		const contextWindow = request.contextWindow

		if (!baseUrl && controller && typeof controller.getProviderConfigStore === "function") {
			const store = controller.getProviderConfigStore()
			const config = store?.read(parseProviderId("ollama"))
			baseUrl = config?.baseUrl?.trim()
		}

		if (!baseUrl) {
			return ProbeOllamaContextResponse.create({
				success: false,
				fitsOnGpu: false,
				gpuPercent: 0,
				cpuPercent: 100,
				error: "Ollama base URL is not configured. Please configure the Ollama address in Settings.",
			})
		}

		const normalizedBaseUrl = normalizeOllamaUrl(baseUrl)
		if (!normalizedBaseUrl) {
			return ProbeOllamaContextResponse.create({
				success: false,
				fitsOnGpu: false,
				gpuPercent: 0,
				cpuPercent: 100,
				error: "Invalid base URL",
			})
		}

		if (!modelName) {
			return ProbeOllamaContextResponse.create({
				success: false,
				fitsOnGpu: false,
				gpuPercent: 0,
				cpuPercent: 100,
				error: "Model name is required",
			})
		}

		const axiosConfig = getOllamaAxiosSettings()
		const requestedNumCtx = Math.max(512, contextWindow)

		// Match the user's configured num_gpu offload setting so the probe reflects real chat VRAM usage
		const configuredNumGpu = controller?.stateManager?.getGlobalSettingsKey?.("ollamaNumGpu")
		const probeOptions: Record<string, number> = {
			num_ctx: requestedNumCtx,
			num_predict: 1,
			num_batch: 512,
			...(typeof configuredNumGpu === "number" && Number.isFinite(configuredNumGpu) && configuredNumGpu >= 0
				? { num_gpu: Math.floor(configuredNumGpu) }
				: {}),
		}

		// Probe Ollama with a ~512-token prompt and num_predict: 1 to exercise full prefill compute buffers.
		// keep_alive: "5m" keeps the model in memory so /api/ps can inspect its VRAM allocation.
		const generateResponse = await axios.post(
			`${normalizedBaseUrl}/api/generate`,
			{
				model: modelName,
				prompt: PROBE_BATCH_PROMPT,
				stream: false,
				keep_alive: "5m",
				options: probeOptions,
			},
			{
				...axiosConfig,
				timeout: 180000,
			},
		)

		// Some Ollama versions / reverse proxies return HTTP 200 with an error field in JSON
		const bodyError = (generateResponse?.data as { error?: string } | undefined)?.error
		if (typeof bodyError === "string" && bodyError.trim().length > 0) {
			if (isOllamaMemoryOrCapacityError(bodyError)) {
				return ProbeOllamaContextResponse.create({
					success: true,
					fitsOnGpu: false,
					gpuPercent: 0,
					cpuPercent: 100,
					error: "",
				})
			}
			return ProbeOllamaContextResponse.create({
				success: false,
				fitsOnGpu: false,
				gpuPercent: 0,
				cpuPercent: 100,
				error: bodyError,
			})
		}

		// Inspect memory distribution in /api/ps
		const psResponse = await axios.get(`${normalizedBaseUrl}/api/ps`, axiosConfig).catch(() => null)
		let models: OllamaPsModel[] = psResponse?.data?.models || []
		let activeModel = findMatchingOllamaModel(models, modelName)

		// Brief retry if /api/ps hasn't updated immediately
		if (!activeModel && models.length === 0) {
			await new Promise((r) => setTimeout(r, 200))
			const retryPs = await axios.get(`${normalizedBaseUrl}/api/ps`, axiosConfig).catch(() => null)
			models = retryPs?.data?.models || []
			activeModel = findMatchingOllamaModel(models, modelName)
		}

		if (!activeModel) {
			return ProbeOllamaContextResponse.create({
				success: false,
				fitsOnGpu: false,
				gpuPercent: 0,
				cpuPercent: 100,
				error: "Model not found in running models list",
			})
		}

		const size = Number(activeModel.size || 0)
		const sizeVram = Number(activeModel.size_vram || 0)
		const allocatedContext = Number(activeModel.context_length || 0)
		// If Ollama reports context_length and silently clamped it below requestedNumCtx,
		// the requested context did not actually fit/allocate as requested.
		const contextHonored = allocatedContext <= 0 || allocatedContext >= requestedNumCtx
		const fitsOnGpu = size > 0 && sizeVram > 0 && sizeVram >= size && contextHonored
		const gpuPercent = size > 0 ? (sizeVram >= size ? 100 : Math.min(99, Math.floor((sizeVram / size) * 100))) : 0
		const cpuPercent = 100 - gpuPercent

		return ProbeOllamaContextResponse.create({
			success: true,
			fitsOnGpu,
			gpuPercent,
			cpuPercent,
			sizeVram,
			size,
		})
	} catch (error: unknown) {
		const axiosErr = error as { response?: { data?: unknown }; message?: string }
		const errData = axiosErr?.response?.data
		const errMessage =
			typeof errData === "string" ? errData : (errData as { error?: string })?.error || axiosErr?.message || ""

		// If the error message indicates memory, VRAM, capacity exhaustion, or context limit,
		// the context size exceeded GPU limits rather than a fatal communication breakdown.
		if (isOllamaMemoryOrCapacityError(errMessage)) {
			return ProbeOllamaContextResponse.create({
				success: true,
				fitsOnGpu: false,
				gpuPercent: 0,
				cpuPercent: 100,
				error: "",
			})
		}

		return ProbeOllamaContextResponse.create({
			success: false,
			fitsOnGpu: false,
			gpuPercent: 0,
			cpuPercent: 100,
			error: errMessage || "Failed to probe Ollama context window",
		})
	}
}
