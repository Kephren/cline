import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { ProbeOllamaContextRequest } from "@shared/proto/cline/models"
import axios from "axios"
import sinon from "sinon"
import type { Controller } from "../../index"
import { probeOllamaContext } from "../probeOllamaContext"

describe("probeOllamaContext", () => {
	let sandbox: sinon.SinonSandbox
	let axiosGet: sinon.SinonStub
	let axiosPost: sinon.SinonStub

	beforeEach(() => {
		sandbox = sinon.createSandbox()
		axiosGet = sandbox.stub(axios, "get")
		axiosPost = sandbox.stub(axios, "post")
	})

	afterEach(() => {
		sandbox.restore()
	})

	const mockController = {} as Controller

	it("reports fitsOnGpu true when model is 100% offloaded to VRAM", async () => {
		axiosPost.resolves({ data: {} })
		axiosGet.resolves({
			data: {
				models: [
					{
						name: "llama3:8b",
						size: 4991221760,
						size_vram: 4991221760,
					},
				],
			},
		})

		const request = ProbeOllamaContextRequest.create({
			baseUrl: "http://localhost:11434",
			modelName: "llama3:8b",
			contextWindow: 16384,
		})

		const response = await probeOllamaContext(mockController, request)

		expect(response.success).toBe(true)
		expect(response.fitsOnGpu).toBe(true)
		expect(response.gpuPercent).toBe(100)
		expect(response.cpuPercent).toBe(0)
		expect(Number(response.sizeVram)).toBe(4991221760)

		// Verify axios calls
		expect(axiosPost.calledOnce).toBe(true)
		expect(axiosPost.firstCall.args[0]).toBe("http://localhost:11434/api/generate")
		const payload = axiosPost.firstCall.args[1]
		expect(payload.model).toBe("llama3:8b")
		expect(typeof payload.prompt).toBe("string")
		expect(payload.prompt.length).toBeGreaterThan(500)
		expect(payload.stream).toBe(false)
		expect(payload.keep_alive).toBe("5m")
		expect(payload.options).toEqual({
			num_ctx: 16384,
			num_predict: 1,
			num_batch: 512,
		})

		expect(axiosGet.calledOnce).toBe(true)
		expect(axiosGet.firstCall.args[0]).toBe("http://localhost:11434/api/ps")
	})

	it("reports fitsOnGpu false when context window causes spillover to CPU RAM", async () => {
		axiosPost.resolves({ data: {} })
		axiosGet.resolves({
			data: {
				models: [
					{
						name: "llama3:8b",
						size: 6000000000,
						size_vram: 4800000000,
					},
				],
			},
		})

		const request = ProbeOllamaContextRequest.create({
			baseUrl: "http://localhost:11434",
			modelName: "llama3:8b",
			contextWindow: 65536,
		})

		const response = await probeOllamaContext(mockController, request)

		expect(response.success).toBe(true)
		expect(response.fitsOnGpu).toBe(false)
		expect(response.gpuPercent).toBe(80)
		expect(response.cpuPercent).toBe(20)
	})

	it("handles Ollama OOM error as fitsOnGpu false", async () => {
		axiosPost.rejects(new Error("CUDA out of memory"))

		const request = ProbeOllamaContextRequest.create({
			baseUrl: "http://localhost:11434",
			modelName: "llama3:8b",
			contextWindow: 131072,
		})

		const response = await probeOllamaContext(mockController, request)

		expect(response.success).toBe(true)
		expect(response.fitsOnGpu).toBe(false)
		expect(response.gpuPercent).toBe(0)
	})

	it("reports success false on network connection failure", async () => {
		axiosPost.rejects(new Error("connect ECONNREFUSED 127.0.0.1:11434"))

		const request = ProbeOllamaContextRequest.create({
			baseUrl: "http://localhost:11434",
			modelName: "llama3:8b",
			contextWindow: 8192,
		})

		const response = await probeOllamaContext(mockController, request)

		expect(response.success).toBe(false)
		expect(response.fitsOnGpu).toBe(false)
		expect(response.error).toContain("ECONNREFUSED")
	})

	it("validates missing model name or invalid baseUrl", async () => {
		const invalidUrlReq = ProbeOllamaContextRequest.create({
			baseUrl: "not_a_valid_url",
			modelName: "llama3:8b",
			contextWindow: 8192,
		})
		const res1 = await probeOllamaContext(mockController, invalidUrlReq)
		expect(res1.success).toBe(false)
		expect(res1.error).toBe("Invalid base URL")

		const missingModelReq = ProbeOllamaContextRequest.create({
			baseUrl: "http://localhost:11434",
			modelName: "",
			contextWindow: 8192,
		})
		const res2 = await probeOllamaContext(mockController, missingModelReq)
		expect(res2.success).toBe(false)
		expect(res2.error).toBe("Model name is required")
	})

	it("returns error when base URL is not provided and not configured in store", async () => {
		const unconfiguredReq = ProbeOllamaContextRequest.create({
			modelName: "llama3:8b",
			contextWindow: 8192,
		})
		const res = await probeOllamaContext(mockController, unconfiguredReq)
		expect(res.success).toBe(false)
		expect(res.error).toBe("Ollama base URL is not configured. Please configure the Ollama address in Settings.")
	})

	it("uses configured baseUrl from providerConfigStore when omitted in request", async () => {
		axiosPost.resolves({ data: {} })
		axiosGet.resolves({
			data: {
				models: [{ name: "llama3:8b", size: 1000, size_vram: 1000 }],
			},
		})

		const controllerWithStore = {
			getProviderConfigStore: () => ({
				read: () => ({ baseUrl: "http://remote-ollama:11434" }),
			}),
		} as unknown as Controller

		const req = ProbeOllamaContextRequest.create({
			modelName: "llama3:8b",
			contextWindow: 8192,
		})
		const res = await probeOllamaContext(controllerWithStore, req)
		expect(res.success).toBe(true)
		expect(axiosPost.firstCall.args[0]).toBe("http://remote-ollama:11434/api/generate")
	})

	it("normalizes malformed base URL (e.g. http:192.168.80.170:22434)", async () => {
		axiosPost.resolves({ data: {} })
		axiosGet.resolves({
			data: {
				models: [{ name: "mannix/Bonsai-2-27B:latest", size: 5000, size_vram: 5000 }],
			},
		})

		const req = ProbeOllamaContextRequest.create({
			baseUrl: "http:192.168.80.170:22434",
			modelName: "mannix/Bonsai-2-27B:latest",
			contextWindow: 16384,
		})
		const res = await probeOllamaContext(mockController, req)
		expect(res.success).toBe(true)
		expect(axiosPost.firstCall.args[0]).toBe("http://192.168.80.170:22434/api/generate")
	})

	it("handles Ollama system memory and runner termination capacity errors as fitsOnGpu false", async () => {
		axiosPost.rejects(new Error("model requires more system memory (25.8 GiB) than is available (14.2 GiB)"))

		const req = ProbeOllamaContextRequest.create({
			baseUrl: "http://192.168.80.170:22434",
			modelName: "mannix/Bonsai-2-27B:latest",
			contextWindow: 262144,
		})
		const res = await probeOllamaContext(mockController, req)
		expect(res.success).toBe(true)
		expect(res.fitsOnGpu).toBe(false)
		expect(res.gpuPercent).toBe(0)
	})

	it("reports fitsOnGpu false when /api/ps shows Ollama clamped context_length below requested num_ctx", async () => {
		axiosPost.resolves({ data: {} })
		axiosGet.resolves({
			data: {
				models: [
					{
						name: "qwen2.5-coder:32b",
						size: 20000000000,
						size_vram: 20000000000,
						context_length: 118784,
					},
				],
			},
		})

		const req = ProbeOllamaContextRequest.create({
			baseUrl: "http://localhost:11434",
			modelName: "qwen2.5-coder:32b",
			contextWindow: 147456,
		})
		const res = await probeOllamaContext(mockController, req)
		expect(res.success).toBe(true)
		expect(res.fitsOnGpu).toBe(false)
	})

	it("handles HTTP 200 JSON error body indicating OOM as fitsOnGpu false", async () => {
		axiosPost.resolves({ data: { error: "CUDA out of memory" } })

		const req = ProbeOllamaContextRequest.create({
			baseUrl: "http://localhost:11434",
			modelName: "qwen2.5-coder:32b",
			contextWindow: 147456,
		})
		const res = await probeOllamaContext(mockController, req)
		expect(res.success).toBe(true)
		expect(res.fitsOnGpu).toBe(false)
		expect(axiosGet.called).toBe(false)
	})

	it("forwards configured ollamaNumGpu from controller stateManager during probe", async () => {
		axiosPost.resolves({ data: {} })
		axiosGet.resolves({
			data: {
				models: [{ name: "qwen2.5-coder:32b", size: 1000, size_vram: 1000, context_length: 65536 }],
			},
		})

		const controllerWithNumGpu = {
			stateManager: {
				getGlobalSettingsKey: (key: string) => (key === "ollamaNumGpu" ? 99 : undefined),
			},
		} as unknown as Controller

		const req = ProbeOllamaContextRequest.create({
			baseUrl: "http://localhost:11434",
			modelName: "qwen2.5-coder:32b",
			contextWindow: 65536,
		})
		const res = await probeOllamaContext(controllerWithNumGpu, req)
		expect(res.success).toBe(true)
		expect(res.fitsOnGpu).toBe(true)
		expect(axiosPost.firstCall.args[1].options.num_gpu).toBe(99)
	})
})
