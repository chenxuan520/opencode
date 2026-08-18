#!/usr/bin/env bun
import { $ } from "bun"
import { createHash } from "crypto"
import { mkdir, rm } from "fs/promises"
import path from "path"

const root = path.resolve(import.meta.dirname, "..")
const dist = path.join(root, "packages/opencode/dist")
const version = (process.env.OPENCODE_VERSION || "").replace(/^v/, "")
const sourceRepo = process.env.GH_REPO || "chenxuan520/opencode"
const tapRepo = process.env.HOMEBREW_TAP_REPO || "chenxuan520/homebrew-tap"
const token = process.env.TAP_GITHUB_TOKEN || process.env.GITHUB_TOKEN

if (!version) throw new Error("OPENCODE_VERSION is required")
if (!token) throw new Error("TAP_GITHUB_TOKEN is required to update the Homebrew tap")

async function sha256(file: string) {
  const data = await Bun.file(path.join(dist, file)).arrayBuffer()
  return createHash("sha256").update(Buffer.from(data)).digest("hex")
}

const linuxArm64Sha = await sha256("opencode-linux-arm64.tar.gz")
const linuxX64Sha = await sha256("opencode-linux-x64.tar.gz")
const macArm64Sha = await sha256("opencode-darwin-arm64.zip")
const macX64Sha = await sha256("opencode-darwin-x64.zip")

const formula = `# typed: false
# frozen_string_literal: true

class Opencode < Formula
  desc "The AI coding agent built for the terminal."
  homepage "https://github.com/${sourceRepo}"
  version "${version.split("-")[0]}"

  depends_on "ripgrep"

  on_macos do
    if Hardware::CPU.intel?
      url "https://github.com/${sourceRepo}/releases/download/v${version}/opencode-darwin-x64.zip"
      sha256 "${macX64Sha}"

      def install
        bin.install "opencode"
      end
    end
    if Hardware::CPU.arm?
      url "https://github.com/${sourceRepo}/releases/download/v${version}/opencode-darwin-arm64.zip"
      sha256 "${macArm64Sha}"

      def install
        bin.install "opencode"
      end
    end
  end

  on_linux do
    if Hardware::CPU.intel? and Hardware::CPU.is_64_bit?
      url "https://github.com/${sourceRepo}/releases/download/v${version}/opencode-linux-x64.tar.gz"
      sha256 "${linuxX64Sha}"

      def install
        bin.install "opencode"
      end
    end
    if Hardware::CPU.arm? and Hardware::CPU.is_64_bit?
      url "https://github.com/${sourceRepo}/releases/download/v${version}/opencode-linux-arm64.tar.gz"
      sha256 "${linuxArm64Sha}"

      def install
        bin.install "opencode"
      end
    end
  end
end
`

const work = path.join(dist, "homebrew-tap")
await rm(work, { recursive: true, force: true })
await $`git clone https://x-access-token:${token}@github.com/${tapRepo}.git ${work}`
await $`git -C ${work} checkout -B main`
await mkdir(path.join(work, "Formula"), { recursive: true })
await Bun.write(path.join(work, "Formula/opencode.rb"), formula)
await $`git -C ${work} config user.name github-actions[bot]`
await $`git -C ${work} config user.email 41898282+github-actions[bot]@users.noreply.github.com`
await $`git -C ${work} add Formula/opencode.rb`
if ((await $`git -C ${work} diff --cached --quiet`.nothrow()).exitCode === 0) {
  console.log("Homebrew formula is already up to date")
  process.exit(0)
}
await $`git -C ${work} commit -m ${`Update opencode to v${version}`}`
await $`git -C ${work} push origin main`
