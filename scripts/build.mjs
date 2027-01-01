import { cp, rm } from 'node:fs/promises';
import * as esbuild from 'esbuild';

const watch = process.argv.includes('--watch');

const copyPublic = {
  name: 'copy-public',
  setup(build) {
    build.onStart(() => cp('public', 'dist', { recursive: true }));
  },
};

await rm('dist', { recursive: true, force: true });

const ctx = await esbuild.context({
  entryPoints: {
    background: 'src/background.ts',
    content: 'src/content/index.ts',
    popup: 'src/popup/popup.ts',
  },
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  // Optional jsPDF features (html(), svg) that this extension never calls.
  external: ['html2canvas', 'dompurify', 'canvg'],
  plugins: [copyPublic],
  logLevel: 'info',
});

if (watch) {
  await ctx.watch();
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
