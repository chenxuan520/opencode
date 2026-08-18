#!/usr/bin/env bun
import { $ } from "bun"
import { mkdir, rm } from "fs/promises"
import path from "path"

const root = path.resolve(import.meta.dirname, "..")
const dist = path.join(root, "packages/opencode/dist")
const scope = process.env.NPM_SCOPE || "@chenxuan520"
const version = (process.env.OPENCODE_VERSION || "").replace(/^v/, "")

if (!version) throw new Error("OPENCODE_VERSION is required")
if (!scope.startsWith("@")) throw new Error("NPM_SCOPE must start with @")

function scoped(name: string) {
  return `${scope}/${name}`
}

async function npmExists(name: string) {
  return (await $`npm view ${name}@${version} version`.nothrow()).exitCode === 0
}

async function publishPackage(dir: string, name: string) {
  if (await npmExists(name)) {
    console.log(`already published ${name}@${version}`)
    return
  }
  await $`npm publish --access public`.cwd(dir)
}

const binaryPackages: Record<string, string> = {}
for (const entry of await Array.fromAsync(new Bun.Glob("*/package.json").scan({ cwd: dist }))) {
  const dir = path.join(dist, path.dirname(entry))
  const pkg = await Bun.file(path.join(dist, entry)).json()
  const originalName = String(pkg.name)
  const packageName = scoped(originalName)
  pkg.name = packageName
  pkg.repository = { type: "git", url: "git+https://github.com/chenxuan520/opencode.git" }
  await Bun.write(path.join(dir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`)
  binaryPackages[packageName] = version
  if (process.platform !== "win32") await $`chmod -R 755 .`.cwd(dir)
  await publishPackage(dir, packageName)
}

const wrapperDir = path.join(dist, "npm-wrapper")
await rm(wrapperDir, { recursive: true, force: true })
await mkdir(path.join(wrapperDir, "bin"), { recursive: true })
await Bun.write(
  path.join(wrapperDir, "bin/opencode.exe"),
  [
    `echo "Error: ${scoped("opencode")}'s postinstall script was not run." >&2`,
    "exit 1",
    "",
  ].join("\n"),
)

const postinstall = await Bun.file(path.join(root, "packages/opencode/script/postinstall.mjs")).text()
const scopedPostinstall = postinstall
  .replace(
    "const targetBinary = path.join(__dirname, \"bin\", \"opencode.exe\")",
    `const targetBinary = path.join(__dirname, "bin", "opencode.exe")\nconst packageScope = ${JSON.stringify(`${scope}/`)}`,
  )
  .replace(/require\.resolve\(`\$\{name\}\/package\.json`\)/, "require.resolve(`${packageScope}${name}/package.json`)")
  .replace(/packageJson\.optionalDependencies\?\.\[name\]/, "packageJson.optionalDependencies?.[`${packageScope}${name}`]")
  .replace(/`\$\{name\}@\$\{version\}`/, "`${packageScope}${name}@${version}`")

await Bun.write(path.join(wrapperDir, "postinstall.mjs"), scopedPostinstall)
await Bun.write(
  path.join(wrapperDir, "package.json"),
  `${JSON.stringify(
    {
      name: scoped("opencode"),
      version,
      license: "MIT",
      repository: { type: "git", url: "git+https://github.com/chenxuan520/opencode.git" },
      bin: { opencode: "./bin/opencode.exe" },
      scripts: { postinstall: "node ./postinstall.mjs" },
      os: ["darwin", "linux", "win32"],
      cpu: ["arm64", "x64"],
      optionalDependencies: binaryPackages,
    },
    null,
    2,
  )}\n`,
)
await Bun.write(path.join(wrapperDir, "LICENSE"), await Bun.file(path.join(root, "LICENSE")).text())
if (process.platform !== "win32") await $`chmod -R 755 .`.cwd(wrapperDir)
await publishPackage(wrapperDir, scoped("opencode"))
