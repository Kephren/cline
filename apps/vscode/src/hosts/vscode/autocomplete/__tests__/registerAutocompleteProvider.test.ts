import { describe, expect, it } from "bun:test"
import * as vscode from "vscode"
import { notifyAutocompleteConfigChanged } from "../autocompleteConfig"
import { registerAutocompleteProvider } from "../registerAutocompleteProvider"

describe("registerAutocompleteProvider", () => {
	it("creates status bar item with On indicator and tooltip containing model name and context size when enabled", async () => {
		const mockStateManager = {
			getGlobalSettingsKey: (key: string) => {
				const map: Record<string, any> = {
					autocompleteEnabled: true,
					autocompleteShareWithChat: false,
					autocompleteBaseUrl: "http://192.168.80.170:11434",
					autocompleteModelId: "mannix/ornith-1.5-27b-a3b-coderx:Q3_K_M",
					autocompleteNumCtx: 65536,
				}
				return map[key]
			},
			getSecretKey: async () => undefined,
			setGlobalState: () => {},
		}

		let capturedStatusBarItem: any = null
		const originalCreateStatusBarItem = vscode.window.createStatusBarItem
		;(vscode.window as any).createStatusBarItem = (alignment: any, priority: any) => {
			const item = {
				alignment,
				priority,
				command: "",
				text: "",
				tooltip: undefined,
				color: undefined,
				show: () => {},
				dispose: () => {},
			}
			capturedStatusBarItem = item
			return item as any
		}

		const mockContext = {
			subscriptions: [],
		} as unknown as vscode.ExtensionContext

		const disposable = registerAutocompleteProvider(mockContext, { stateManager: mockStateManager })
		expect(disposable).toBeDefined()
		expect(capturedStatusBarItem).toBeDefined()

		// Wait for async updateStatusBar to finish
		await new Promise((r) => setTimeout(r, 50))

		expect(capturedStatusBarItem.text).toBe("$(sparkle) Cline Autocomplete: On")
		expect(capturedStatusBarItem.tooltip).toBeDefined()

		const tooltipString = capturedStatusBarItem.tooltip?.value || String(capturedStatusBarItem.tooltip)
		expect(tooltipString).toContain("mannix/ornith-1.5-27b-a3b-coderx:Q3_K_M")
		expect(tooltipString).toContain("65,536 (64K)")
		expect(tooltipString).toContain("Enabled")
		expect(tooltipString).toContain("http://192.168.80.170:11434")

		disposable.dispose()
		vscode.window.createStatusBarItem = originalCreateStatusBarItem
	})

	it("defaults to Off in the status bar and updates reactively when config changes", async () => {
		let enabled: boolean | undefined = undefined
		const mockStateManager = {
			getGlobalSettingsKey: (key: string) => {
				if (key === "autocompleteEnabled") return enabled
				if (key === "autocompleteShareWithChat") return false
				return undefined
			},
			getSecretKey: async () => undefined,
			setGlobalState: (key: string, val: any) => {
				if (key === "autocompleteEnabled") enabled = val
			},
		}

		let capturedStatusBarItem: any = null
		const originalCreateStatusBarItem = vscode.window.createStatusBarItem
		;(vscode.window as any).createStatusBarItem = (alignment: any, priority: any) => {
			const item = {
				alignment,
				priority,
				command: "",
				text: "",
				tooltip: undefined,
				color: undefined,
				show: () => {},
				dispose: () => {},
			}
			capturedStatusBarItem = item
			return item as any
		}

		const mockContext = {
			subscriptions: [],
		} as unknown as vscode.ExtensionContext

		const disposable = registerAutocompleteProvider(mockContext, { stateManager: mockStateManager })
		await new Promise((r) => setTimeout(r, 50))

		expect(capturedStatusBarItem.text).toBe("$(circle-slash) Cline Autocomplete: Off")
		expect(capturedStatusBarItem.color).toBeDefined()
		const offTooltip = capturedStatusBarItem.tooltip?.value || String(capturedStatusBarItem.tooltip)
		expect(offTooltip).toContain("Disabled")

		enabled = true
		notifyAutocompleteConfigChanged()
		await new Promise((r) => setTimeout(r, 50))

		expect(capturedStatusBarItem.text).toBe("$(sparkle) Cline Autocomplete: On")
		expect(capturedStatusBarItem.color).toBeUndefined()
		const onTooltip = capturedStatusBarItem.tooltip?.value || String(capturedStatusBarItem.tooltip)
		expect(onTooltip).toContain("Enabled")

		disposable.dispose()
		vscode.window.createStatusBarItem = originalCreateStatusBarItem
	})
})
