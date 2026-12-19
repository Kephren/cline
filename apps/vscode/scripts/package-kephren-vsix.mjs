#!/usr/bin/env node
/**
 * Builds and packages a universal VS Code VSIX named:
 *   dist/cline-<version>-kephren-<YYYY-MM-DD>.vsix
 * plus a matching `.sha256` checksum file and verifies the VSIX contains no
 * platform-specific native binaries or TargetPlatform lock.
 *
 * Usage:
 *   bun run package:release                         # from apps/vscode (or bun run package:vscode:release from repo root)
 *   node scripts/package-kephren-vsix.mjs --date 2026-12-19
 *   node scripts/package-kephren-vsix.mjs --skip-sdk
 *   node scripts/package-kephren-vsix.mjs --publish [--repo Kephren/cline] [--prerelease]
 */

import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const vscodeDir = path.resolve(__dirname, "..")
const repoRoot = path.resolve(vscodeDir, "../..")

function parseArgs(argv) {
	const opts = {
		date: process.env.RELEASE_DATE || "",
		skipSdk: false,
		skipBuild: false,
		publish: false,
		prerelease: false,
		repo: process.env.GITHUB_REPOSITORY || "Kephren/cline",
		notes: "",
	}
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]
		if (arg === "--date" && argv[i + 1]) {
			opts.date = argv[++i]
		} else if (arg === "--skip-sdk") {
			opts.skipSdk = true
		} else if (arg === "--skip-build") {
			opts.skipBuild = true
		} else if (arg === "--publish") {
			opts.publish = true
		} else if (arg === "--prerelease") {
			opts.prerelease = true
		} else if (arg === "--repo" && argv[i + 1]) {
			opts.repo = argv[++i]
		} else if (arg === "--notes" && argv[i + 1]) {
			opts.notes = argv[++i]
		} else if (arg === "-h" || arg === "--help") {
			console.log(
				[
					"Usage: node scripts/package-kephren-vsix.mjs [options]",
					"",
					"Options:",
					"  --date YYYY-MM-DD   Override release date suffix (defaults to today)",
					"  --skip-sdk          Skip running `bun run build:sdk` from repo root",
					"  --skip-build        Skip webview/esbuild steps and package existing build",
					"  --publish           Create/update the GitHub Release via `gh` CLI",
					"  --repo OWNER/REPO   Target GitHub repo for --publish (default: Kephren/cline)",
					"  --prerelease        Mark GitHub Release as a prerelease (with --publish)",
					"  --notes TEXT        Custom release notes (with --publish)",
				].join("\n"),
			)
			process.exit(0)
		}
	}
	return opts
}

function resolveDate(raw) {
	if (raw) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
			throw new Error(`Invalid --date '${raw}': expected YYYY-MM-DD (e.g. 2026-12-19)`)
		}
		return raw
	}
	const now = new Date()
	const y = now.getFullYear()
	const m = String(now.getMonth() + 1).padStart(2, "0")
	const d = String(now.getDate()).padStart(2, "0")
	return `${y}-${m}-${d}`
}

function run(cmd, args, cwd) {
	console.log(`\n$ (${path.relative(repoRoot, cwd) || "."}) ${cmd} ${args.join(" ")}`)
	const result = spawnSync(cmd, args, { cwd, stdio: "inherit" })
	if (result.status !== 0) {
		throw new Error(`Command failed (${result.status}): ${cmd} ${args.join(" ")}`)
	}
}

function verifyUniversalVsix(vsixPath) {
	const listing = execFileSync("unzip", ["-Z1", vsixPath], { encoding: "utf8" })
		.split(/\r?\n/)
		.filter(Boolean)

	const nativePattern = /(\.node$|\.exe$|\.dylib$|\.so(\.\d+)*$)/i
	const nativeFiles = listing.filter((entry) => nativePattern.test(entry))
	if (nativeFiles.length > 0) {
		throw new Error(
			`VSIX is NOT universal — found platform-specific native binaries:\n  ${nativeFiles.join("\n  ")}`,
		)
	}

	const manifest = execFileSync("unzip", ["-p", vsixPath, "extension.vsixmanifest"], {
		encoding: "utf8",
	})
	if (/TargetPlatform\s*=/i.test(manifest)) {
		throw new Error("VSIX is NOT universal — extension.vsixmanifest contains a TargetPlatform attribute.")
	}

	console.log(`Verified universal VSIX (${listing.length} files, 0 native binaries, no TargetPlatform lock).`)
}

function writeSha256(filePath) {
	const hash = createHash("sha256").update(readFileSync(filePath)).digest("hex")
	const filename = path.basename(filePath)
	const shaPath = `${filePath}.sha256`
	writeFileSync(shaPath, `${hash}  ${filename}\n`, "utf8")
	return { hash, shaPath }
}

function publishToGithubRelease({ repo, tag, vsixPath, shaPath, prerelease, notes, version, date }) {
	const defaultNotes = [
		`Universal VS Code VSIX build for **v${version}** (\`${tag}\`).`,
		"",
		"Works on macOS (Apple Silicon & Intel), Linux, and Windows — no local build required.",
		"",
		"### Install",
		"```bash",
		`code --install-extension ${path.basename(vsixPath)} --force`,
		"```",
	].join("\n")

	const check = spawnSync("gh", ["release", "view", tag, "--repo", repo], { stdio: "ignore" })
	if (check.status === 0) {
		console.log(`Release ${tag} already exists on ${repo}; uploading updated assets (--clobber)...`)
		run("gh", ["release", "upload", tag, vsixPath, shaPath, "--repo", repo, "--clobber"], repoRoot)
		return
	}

	const createArgs = [
		"release",
		"create",
		tag,
		vsixPath,
		shaPath,
		"--repo",
		repo,
		"--title",
		tag,
		"--notes",
		notes || defaultNotes,
	]
	if (prerelease) {
		createArgs.push("--prerelease")
	}
	console.log(`Creating GitHub Release ${tag} on ${repo} (${date})...`)
	run("gh", createArgs, repoRoot)
}

function main() {
	const opts = parseArgs(process.argv.slice(2))
	const date = resolveDate(opts.date)
	const pkg = JSON.parse(readFileSync(path.join(vscodeDir, "package.json"), "utf8"))
	const version = pkg.version
	if (!version) {
		throw new Error("Could not read version from apps/vscode/package.json")
	}

	const vsixName = `cline-${version}-kephren-${date}.vsix`
	const tag = `v${version}-kephren-${date}`
	const vsixPath = path.join(vscodeDir, "dist", vsixName)
	const latestAliasPath = path.join(vscodeDir, "dist", "cline.vsix")

	if (!opts.skipSdk && !opts.skipBuild) {
		run("bun", ["run", "build:sdk"], repoRoot)
	}

	// `vsce package` invokes `vscode:prepublish` (`bun run package`: check-types, lint,
	// build:webview, and esbuild --production), so no duplicate pre-build is needed.
	run(
		"bunx",
		["vsce", "package", "--no-dependencies", "--allow-package-secrets", "sendgrid", "--out", `dist/${vsixName}`],
		vscodeDir,
	)

	if (!existsSync(vsixPath)) {
		throw new Error(`Expected VSIX not found at ${vsixPath}`)
	}

	verifyUniversalVsix(vsixPath)
	copyFileSync(vsixPath, latestAliasPath)
	const { hash, shaPath } = writeSha256(vsixPath)
	const sizeMb = (statSync(vsixPath).size / (1024 * 1024)).toFixed(2)

	console.log("\n============================================================")
	console.log(`Universal VSIX ready: ${vsixPath} (${sizeMb} MB)`)
	console.log(`SHA-256:              ${hash}`)
	console.log(`Checksum file:        ${shaPath}`)
	console.log(`Release tag:          ${tag}`)
	console.log("============================================================\n")

	if (opts.publish) {
		publishToGithubRelease({
			repo: opts.repo,
			tag,
			vsixPath,
			shaPath,
			prerelease: opts.prerelease,
			notes: opts.notes,
			version,
			date,
		})
	} else {
		console.log("To publish this release to GitHub:")
		console.log(
			`  gh release create ${tag} apps/vscode/dist/${vsixName} apps/vscode/dist/${vsixName}.sha256 --repo ${opts.repo} --target main --title "${tag}"`,
		)
	}
}

main()
