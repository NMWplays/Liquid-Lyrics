import { dirname, relative, resolve } from "node:path";

function inlineWorkerPlugin() {
  return {
    name: "inline-worker",
    setup(build) {
      build.onResolve({ filter: /\?worker$/ }, (args) => {
        const file = resolve(args.resolveDir, args.path.replace(/\?worker$/, ""));
        return {
          path: relative(process.cwd(), file).replace(/\\/g, "/"),
          namespace: "inline-worker",
          pluginData: { file },
        };
      });
      build.onLoad({ filter: /.*/, namespace: "inline-worker" }, async (args) => {
        const result = await build.esbuild.build({
          entryPoints: [args.pluginData.file],
          bundle: true,
          write: false,
          format: "iife",
          platform: "browser",
          target: build.initialOptions.target,
          minify: true,
          metafile: true,
        });
        return {
          contents: result.outputFiles[0].text,
          loader: "text",
          watchFiles: Object.keys(result.metafile.inputs).map((file) => resolve(file)),
        };
      });
    },
  };
}

export function spicetifyOptions({ entry, host = "src/host.ts", plugins = [], ...rest }) {
  const entryPath = resolve(entry).replace(/\\/g, "/");
  const hostPath = resolve(host).replace(/\\/g, "/");
  return {
    ...rest,
    stdin: {
      contents: [
        `import start from ${JSON.stringify(entryPath)};`,
        `import { whenHostReady } from ${JSON.stringify(hostPath)};`,
        "whenHostReady().then(() => start());",
      ].join("\n"),
      resolveDir: dirname(entryPath),
      sourcefile: "spicetify-entry.js",
      loader: "js",
    },
    bundle: true,
    format: "iife",
    plugins: [...plugins, inlineWorkerPlugin()],
  };
}
