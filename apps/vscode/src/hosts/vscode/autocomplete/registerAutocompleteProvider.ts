import * as vscode from "vscode"
import { getEffectiveAutocompleteConfig, onAutocompleteConfigChanged, type StateProviderLike } from "./autocompleteConfig"
import { ClineInlineCompletionProvider } from "./InlineCompletionProvider"

export function registerAutocompleteProvider(
	context: vscode.ExtensionContext,
	stateProvider: StateProviderLike,
): vscode.Disposable {
	const disposables: vscode.Disposable[] = []

	const provider = new ClineInlineCompletionProvider(stateProvider)
	const selector: vscode.DocumentSelector = [{ scheme: "file" }, { scheme: "untitled" }, { pattern: "**" }]

	disposables.push(vscode.languages.registerInlineCompletionItemProvider(selector, provider))

	// Preload autocomplete model when the extension is first loaded with infinite keep_alive (-1)
	// (no-op if autocomplete is disabled, which is the default)
	void (async () => {
		// Yield slightly to ensure stateManager and network listeners are initialized (especially in remote sessions)
		await new Promise((r) => setTimeout(r, 1000))
		await provider.preloadOnStartup()
	})()

	const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99)
	statusBarItem.command = "cline.toggleAutocomplete"

	const updateStatusBar = async () => {
		const config = await getEffectiveAutocompleteConfig(stateProvider)
		statusBarItem.text = config.enabled ? `$(sparkle) Cline Autocomplete: On` : `$(circle-slash) Cline Autocomplete: Off`
		statusBarItem.color = config.enabled ? undefined : new vscode.ThemeColor("descriptionForeground")

		const ctxFormatted =
			config.numCtx >= 1024
				? `${config.numCtx.toLocaleString()} (${Math.round(config.numCtx / 1024)}K)`
				: `${config.numCtx}`

		const md = new vscode.MarkdownString("", true)
		md.isTrusted = true
		md.supportThemeIcons = true
		md.appendMarkdown(`**Cline Inline Autocomplete**\n\n`)
		md.appendMarkdown(`- **Status:** ${config.enabled ? "$(check) Enabled" : "$(x) Disabled"}\n`)
		md.appendMarkdown(`- **Model:** \`${config.modelId || "Not selected"}\`\n`)
		md.appendMarkdown(`- **Context Size:** ${ctxFormatted}\n`)
		if (config.baseUrl) {
			md.appendMarkdown(`- **Endpoint:** \`${config.baseUrl}\`\n`)
		}
		md.appendMarkdown(`\n---\n\n*Click to toggle*`)
		statusBarItem.tooltip = md
	}

	void updateStatusBar()
	statusBarItem.show()
	disposables.push(statusBarItem)

	const unsubscribeConfig = onAutocompleteConfigChanged(() => {
		void updateStatusBar()
	})
	disposables.push({ dispose: unsubscribeConfig })

	disposables.push(
		vscode.window.onDidChangeActiveTextEditor(() => {
			void updateStatusBar()
		}),
	)

	disposables.push(
		vscode.window.onDidChangeWindowState((e) => {
			if (e.focused) {
				void updateStatusBar()
			}
		}),
	)

	disposables.push(
		vscode.commands.registerCommand("cline.toggleAutocomplete", async () => {
			const stateManager = stateProvider.stateManager || stateProvider.controller?.stateManager
			if (stateManager && stateManager.setGlobalState) {
				const current = stateManager.getGlobalSettingsKey("autocompleteEnabled") ?? false
				const next = !current
				await stateManager.setGlobalState("autocompleteEnabled", next)
				await updateStatusBar()
				const postState = stateProvider.postStateToWebview || stateProvider.controller?.postStateToWebview
				if (postState) {
					void postState.call(stateProvider.postStateToWebview ? stateProvider : stateProvider.controller)
				}
				if (next) {
					void provider.preloadModel()
				}
				vscode.window.showInformationMessage(`Cline Autocomplete is now ${next ? "enabled" : "disabled"}.`)
			}
		}),
	)

	return vscode.Disposable.from(...disposables)
}
