import { toLegacyApiProvider } from "@/shared/model-catalog/provider-helpers"
import { Empty } from "@/shared/proto/cline/common"
import { CommitModelSelectionRequest } from "@/shared/proto/cline/models"
import { getProviderModelIdKey } from "@/shared/storage/provider-keys"
import {
	hasProviderCatalogStateController,
	type ProviderCatalogController,
	parseModeRequest,
	parseProviderIdRequest,
	toModelSelection,
} from "./providerCatalogShared"

export async function commitModelSelection(
	controller: ProviderCatalogController,
	request: CommitModelSelectionRequest,
): Promise<Empty> {
	const providerId = parseProviderIdRequest(request.providerId)
	const mode = parseModeRequest(request.mode)
	const selection = toModelSelection(request, providerId)
	const previousApiConfiguration = hasProviderCatalogStateController(controller)
		? controller.stateManager.getApiConfiguration?.()
		: undefined
	const cachedModels = controller.getProviderCatalog().peekModels(providerId)
	const baseModelInfoHint = cachedModels?.ok ? cachedModels.models.get(selection.modelId) : undefined
	if (baseModelInfoHint) {
		controller.getProviderConfigStore().commitSelection(providerId, mode, selection, baseModelInfoHint)
	} else {
		controller.getProviderConfigStore().commitSelection(providerId, mode, selection)
	}

	const resolved = controller.getProviderConfigStore().readSelection(providerId, mode)

	if (hasProviderCatalogStateController(controller)) {
		const updates: Record<string, any> = {
			[`${mode}ModeApiProvider`]: toLegacyApiProvider(providerId.toString()),
			[getProviderModelIdKey(toLegacyApiProvider(providerId.toString()), mode)]: selection.modelId,
		}
		if (providerId.toString() === "ollama") {
			const ctx = selection.overrides?.contextWindow ?? resolved?.modelInfo?.contextWindow
			const providerPatch: { contextWindow?: number; reasoning?: { enabled: boolean } } = {}
			if (typeof ctx === "number" && ctx > 0) {
				updates.ollamaApiOptionsCtxNum = String(ctx)
				providerPatch.contextWindow = Math.floor(ctx)
			}
			const temp =
				selection.overrides?.temperature ??
				(typeof resolved?.modelInfo?.temperature === "number" &&
				Number.isFinite(resolved.modelInfo.temperature) &&
				(previousApiConfiguration?.ollamaTemperature === undefined || resolved.modelInfo.temperature > 0)
					? resolved.modelInfo.temperature
					: undefined)
			if (typeof temp === "number" && Number.isFinite(temp)) {
				updates.ollamaTemperature = temp
			}
			const reasoning = selection.overrides?.supportsReasoning ?? resolved?.modelInfo?.supportsReasoning
			if (typeof reasoning === "boolean") {
				updates.ollamaReasoning = reasoning
				providerPatch.reasoning = { enabled: reasoning }
			}
			// Keep providers.json (ProviderConfigStore) in lockstep with models.json and
			// globalState so Settings, Chat Area, and resolveOllamaProviderConfig never drift.
			if (Object.keys(providerPatch).length > 0 && typeof controller.getProviderConfigStore().write === "function") {
				controller.getProviderConfigStore().write(providerId, providerPatch)
			}
		}
		controller.stateManager.setGlobalStateBatch(updates)
		await controller.stateManager.flushPendingState?.()
		const nextApiConfiguration = controller.stateManager.getApiConfiguration?.()
		if (nextApiConfiguration) {
			controller.handleApiConfigurationChanged?.(previousApiConfiguration ?? {}, nextApiConfiguration)
		}
		// A model-only commit changes state the chat view renders (the model
		// label under the input reads `apiConfiguration` from pushed state),
		// so push the updated state instead of waiting for an unrelated
		// action (e.g. sending a message) to refresh it.
		await controller.postStateToWebview?.()
	}

	return Empty.create()
}
