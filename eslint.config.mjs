import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([...nextVitals, ...nextTypescript, globalIgnores([".next/**", "next-env.d.ts", "public/3d/draco/draco_wasm_wrapper.js"])]);

