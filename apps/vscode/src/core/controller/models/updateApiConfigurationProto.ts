import { Empty } from "@shared/proto/cline/common"
import type { UpdateApiConfigurationRequest } from "@shared/proto/cline/models"
import { convertProtoToApiProvider } from "@shared/proto-conversions/models/api-configuration-conversion"
import {
	fromProtobufLiteLLMModelInfo,
	fromProtobufModelInfo,
	fromProtobufOcaModelInfo,
	fromProtobufOpenAiCompatibleModelInfo,
} from "@shared/proto-conversions/models/typeConversion"
import { OpenaiReasoningEffort } from "@shared/storage/types"
import { Logger } from "@/shared/services/Logger"
import type { Controller } from "../index"
import { clearOrganizationForClinePassProviderSelection } from "./handleClinePassProviderSelection"
import { normalizeProviderSwitchModel } from "./providerSwitchNormalization"
import { createTaskApiModelShim, resolveActiveModelIdFromApiConfiguration } from "./taskApiModel"
import { parseProviderId } from "@/sdk/model-catalog/provider-id"

/**
 * Updates API configuration
 * @param controller The controller instance
 * @param request The update API configuration request
 * @returns Empty response
 */
export async function updateApiConfigurationProto(
	controller: Controller,
	request: UpdateApiConfigurationRequest,
): Promise<Empty> {
	try {
		if (!request.apiConfiguration) {
			Logger.log("[APICONFIG: updateApiConfigurationProto] API configuration is required")
			throw new Error("API configuration is required")
		}

		const protoApiConfiguration = request.apiConfiguration

		const convertedApiConfigurationFromProto = {
			...protoApiConfiguration,
			// Convert proto ApiProvider enums to native string types
			planModeApiProvider:
				protoApiConfiguration.planModeApiProvider !== undefined
					? convertProtoToApiProvider(protoApiConfiguration.planModeApiProvider!)
					: undefined,
			actModeApiProvider:
				protoApiConfiguration.actModeApiProvider !== undefined
					? convertProtoToApiProvider(protoApiConfiguration.actModeApiProvider!)
					: undefined,

			// Convert ModelInfo objects (empty arrays → undefined)
			// Plan Mode
			planModeOpenRouterModelInfo: protoApiConfiguration.planModeOpenRouterModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.planModeOpenRouterModelInfo)
				: undefined,
			planModeClineModelInfo: protoApiConfiguration.planModeClineModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.planModeClineModelInfo)
				: undefined,
			planModeClinePassModelInfo: protoApiConfiguration.planModeClinePassModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.planModeClinePassModelInfo)
				: undefined,
			planModeOpenAiModelInfo: protoApiConfiguration.planModeOpenAiModelInfo
				? fromProtobufOpenAiCompatibleModelInfo(protoApiConfiguration.planModeOpenAiModelInfo)
				: undefined,
			planModeHuggingFaceModelInfo: protoApiConfiguration.planModeHuggingFaceModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.planModeHuggingFaceModelInfo)
				: undefined,
			planModeLiteLlmModelInfo: protoApiConfiguration.planModeLiteLlmModelInfo
				? fromProtobufLiteLLMModelInfo(protoApiConfiguration.planModeLiteLlmModelInfo)
				: undefined,
			planModeRequestyModelInfo: protoApiConfiguration.planModeRequestyModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.planModeRequestyModelInfo)
				: undefined,
			planModeGroqModelInfo: protoApiConfiguration.planModeGroqModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.planModeGroqModelInfo)
				: undefined,
			planModeHuaweiCloudMaasModelInfo: protoApiConfiguration.planModeHuaweiCloudMaasModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.planModeHuaweiCloudMaasModelInfo)
				: undefined,
			planModeBasetenModelInfo: protoApiConfiguration.planModeBasetenModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.planModeBasetenModelInfo)
				: undefined,
			planModeVercelAiGatewayModelInfo: protoApiConfiguration.planModeVercelAiGatewayModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.planModeVercelAiGatewayModelInfo)
				: undefined,
			planModeOcaModelInfo: protoApiConfiguration.planModeOcaModelInfo
				? fromProtobufOcaModelInfo(protoApiConfiguration.planModeOcaModelInfo)
				: undefined,
			planModeAihubmixModelInfo: protoApiConfiguration.planModeAihubmixModelInfo
				? fromProtobufOpenAiCompatibleModelInfo(protoApiConfiguration.planModeAihubmixModelInfo)
				: undefined,

			// Act Mode
			actModeOpenRouterModelInfo: protoApiConfiguration.actModeOpenRouterModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.actModeOpenRouterModelInfo)
				: undefined,
			actModeClineModelInfo: protoApiConfiguration.actModeClineModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.actModeClineModelInfo)
				: undefined,
			actModeClinePassModelInfo: protoApiConfiguration.actModeClinePassModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.actModeClinePassModelInfo)
				: undefined,
			actModeOpenAiModelInfo: protoApiConfiguration.actModeOpenAiModelInfo
				? fromProtobufOpenAiCompatibleModelInfo(protoApiConfiguration.actModeOpenAiModelInfo)
				: undefined,
			actModeLiteLlmModelInfo: protoApiConfiguration.actModeLiteLlmModelInfo
				? fromProtobufLiteLLMModelInfo(protoApiConfiguration.actModeLiteLlmModelInfo)
				: undefined,
			actModeRequestyModelInfo: protoApiConfiguration.actModeRequestyModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.actModeRequestyModelInfo)
				: undefined,
			actModeGroqModelInfo: protoApiConfiguration.actModeGroqModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.actModeGroqModelInfo)
				: undefined,
			actModeHuggingFaceModelInfo: protoApiConfiguration.actModeHuggingFaceModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.actModeHuggingFaceModelInfo)
				: undefined,
			actModeHuaweiCloudMaasModelInfo: protoApiConfiguration.actModeHuaweiCloudMaasModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.actModeHuaweiCloudMaasModelInfo)
				: undefined,
			actModeBasetenModelInfo: protoApiConfiguration.actModeBasetenModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.actModeBasetenModelInfo)
				: undefined,
			actModeVercelAiGatewayModelInfo: protoApiConfiguration.actModeVercelAiGatewayModelInfo
				? fromProtobufModelInfo(protoApiConfiguration.actModeVercelAiGatewayModelInfo)
				: undefined,
			actModeOcaModelInfo: protoApiConfiguration.actModeOcaModelInfo
				? fromProtobufOcaModelInfo(protoApiConfiguration.actModeOcaModelInfo)
				: undefined,
			actModeAihubmixModelInfo: protoApiConfiguration.actModeAihubmixModelInfo
				? fromProtobufOpenAiCompatibleModelInfo(protoApiConfiguration.actModeAihubmixModelInfo)
				: undefined,
			geminiPlanModeThinkingLevel: protoApiConfiguration.geminiPlanModeThinkingLevel,
			geminiActModeThinkingLevel: protoApiConfiguration.geminiActModeThinkingLevel,
			planModeReasoningEffort: protoApiConfiguration.planModeReasoningEffort as OpenaiReasoningEffort | undefined,
			actModeReasoningEffort: protoApiConfiguration.actModeReasoningEffort as OpenaiReasoningEffort | undefined,
		}

		const previousApiConfiguration = controller.stateManager.getApiConfiguration()
		const normalizedApiConfiguration = normalizeProviderSwitchModel(
			controller.getProviderConfigStore(),
			previousApiConfiguration,
			convertedApiConfigurationFromProto,
		)

		// Update the API configuration in storage
		controller.stateManager.setApiConfiguration(normalizedApiConfiguration)
		clearOrganizationForClinePassProviderSelection(controller, normalizedApiConfiguration)

		// Sync Ollama fields to ProviderConfigStore (providers.json + models.json) so
		// globalState, providers.json, and per-model overrides never drift out of sync.
		try {
			const store = controller.getProviderConfigStore?.()
			if (store) {
				const ollamaProviderId = parseProviderId("ollama")
				const providerPatch: {
					baseUrl?: string
					contextWindow?: number
					reasoning?: { enabled: boolean }
				} = {}

				if (normalizedApiConfiguration.ollamaBaseUrl !== previousApiConfiguration.ollamaBaseUrl) {
					providerPatch.baseUrl = normalizedApiConfiguration.ollamaBaseUrl?.trim() ?? ""
				}
				const ctxChanged =
					normalizedApiConfiguration.ollamaApiOptionsCtxNum !== previousApiConfiguration.ollamaApiOptionsCtxNum
				let parsedCtx: number | undefined
				if (ctxChanged) {
					const rawCtx = normalizedApiConfiguration.ollamaApiOptionsCtxNum?.trim()
					const numCtx = rawCtx ? Number.parseInt(rawCtx, 10) : Number.NaN
					parsedCtx = Number.isFinite(numCtx) && numCtx > 0 ? Math.floor(numCtx) : 0
					providerPatch.contextWindow = parsedCtx
				}
				if (typeof normalizedApiConfiguration.ollamaReasoning === "boolean") {
					providerPatch.reasoning = {
						enabled: normalizedApiConfiguration.ollamaReasoning,
					}
				}
				if (Object.keys(providerPatch).length > 0 && typeof store.write === "function") {
					store.write(ollamaProviderId, providerPatch)
				}

				// Mirror updated contextWindow / temperature / reasoning into stored Ollama
				// model overrides so resolveOllamaProviderConfig and Settings stay aligned.
				const tempChanged =
					typeof normalizedApiConfiguration.ollamaTemperature === "number" &&
					Number.isFinite(normalizedApiConfiguration.ollamaTemperature) &&
					normalizedApiConfiguration.ollamaTemperature !== previousApiConfiguration.ollamaTemperature
				const reasoningChanged =
					typeof normalizedApiConfiguration.ollamaReasoning === "boolean" &&
					normalizedApiConfiguration.ollamaReasoning !== previousApiConfiguration.ollamaReasoning
				if (
					(ctxChanged || tempChanged || reasoningChanged) &&
					typeof store.readSelection === "function" &&
					typeof store.commitSelection === "function"
				) {
					for (const mode of ["act", "plan"] as const) {
						const existing = store.readSelection(ollamaProviderId, mode)
						if (existing?.modelId) {
							const nextOverrides = { ...(existing.overrides ?? {}) }
							if (ctxChanged) {
								if (parsedCtx && parsedCtx > 0) {
									nextOverrides.contextWindow = parsedCtx
								} else {
									delete nextOverrides.contextWindow
								}
							}
							if (tempChanged && typeof normalizedApiConfiguration.ollamaTemperature === "number") {
								nextOverrides.temperature = normalizedApiConfiguration.ollamaTemperature
							}
							if (reasoningChanged && typeof normalizedApiConfiguration.ollamaReasoning === "boolean") {
								nextOverrides.supportsReasoning = normalizedApiConfiguration.ollamaReasoning
							}
							store.commitSelection(
								ollamaProviderId,
								mode,
								{
									providerId: ollamaProviderId,
									modelId: existing.modelId,
									overrides: nextOverrides,
								},
								existing.modelInfo,
							)
						}
					}
				}
			}
		} catch (err) {
			Logger.warn("[APICONFIG] Failed to sync Ollama settings to provider config store:", err)
		}

		// Update the task's API handler if there's an active task
		if (controller.task) {
			const currentMode = controller.stateManager.getGlobalSettingsKey("mode")
			const modelId = resolveActiveModelIdFromApiConfiguration(normalizedApiConfiguration, currentMode)
			controller.task.api = createTaskApiModelShim(modelId)
		}
		controller.handleApiConfigurationChanged(previousApiConfiguration, normalizedApiConfiguration)

		// Post updated state to webview
		await controller.postStateToWebview()

		return Empty.create()
	} catch (error) {
		Logger.error(`Failed to update API configuration: ${error}`)
		throw error
	}
}
