// Trains a grid of world models from weak to strong for the "weak model"
// sliders, measures each on unseen mazes, and writes a manifest.
//   npx tsx scripts/train-presets.ts            (reuses models already on disk)
//   npx tsx scripts/train-presets.ts --retrain  (trains every preset from scratch)
// Output: public/models/m{mazes}-s{steps}/model.json + public/models/presets.json
import "./shim-node-util"; // must come before tfjs-node (Node 24 fix)
import * as tfn from "@tensorflow/tfjs-node";
import { existsSync, mkdirSync, writeFileSync } from "fs";
import { collectRaw, moveToSample } from "@/lib/env";
import {
  createWorldModel,
  findMistakes,
  predictTransitions,
  type Preset,
  type TF,
} from "@/lib/worldModel";

// Slider stops. Max = what scripts/generate-data.ts uses (2000 mazes x 50 steps).
// Below ~100 mazes the models are mostly noise (<10% accurate), so they're left out.
const MAZES = [100, 500, 1000, 2000];
const STEPS = [5, 10, 25, 50];
const EPOCHS = 20; // same as scripts/train.ts
const EVAL_MAZES = 500; // fresh random mazes, never in any training set

const RETRAIN = process.argv.includes("--retrain");

const tf = tfn as unknown as TF;

async function main() {
  const evalMazes = collectRaw(EVAL_MAZES, 1).mazes;
  const presets: Preset[] = [];

  for (const mazes of MAZES) {
    for (const steps of STEPS) {
      const dir = `m${mazes}-s${steps}`;
      const path = `public/models/${dir}`;
      const reuse = !RETRAIN && existsSync(`${path}/model.json`);

      let model;
      if (reuse) {
        model = (await tfn.loadLayersModel(`file://./${path}/model.json`)) as never as ReturnType<typeof createWorldModel>;
      } else {
        const ds = collectRaw(mazes, steps);
        const samples = ds.moves.map((m) => moveToSample(ds, m));
        const inputs = tfn.tensor2d(samples.map((s) => s.input));
        const targets = tfn.tensor2d(samples.map((s) => s.target));
        model = createWorldModel(tf);
        await model.fit(inputs as never, targets as never, { epochs: EPOCHS, batchSize: 256, verbose: 0 });
        inputs.dispose();
        targets.dispose();
      }

      // Accuracy on unseen mazes, overall and on blocked moves only.
      let total = 0, wrong = 0, blocked = 0, blockedWrong = 0;
      for (const grid of evalMazes) {
        const r = findMistakes(grid, predictTransitions(tf, model, grid));
        total += r.totalMoves;
        wrong += r.mistakes.length;
        blocked += r.blockedMoves;
        blockedWrong += r.blockedWrong;
      }

      if (!reuse) {
        mkdirSync(path, { recursive: true });
        await (model as unknown as tfn.LayersModel).save(`file://./${path}`);
      }
      model.dispose();

      const preset: Preset = {
        mazes,
        steps,
        url: `/models/${dir}/model.json`,
        accuracy: 1 - wrong / total,
        blockedAccuracy: 1 - blockedWrong / blocked,
      };
      presets.push(preset);
      console.log(
        `${String(mazes).padStart(4)} mazes x ${String(steps).padStart(2)} steps ` +
          `(${String(mazes * steps).padStart(6)} examples) ${reuse ? "[reused] " : "[trained]"}: ` +
          `accuracy ${(preset.accuracy * 100).toFixed(1)}%, blocked ${(preset.blockedAccuracy * 100).toFixed(1)}%`,
      );
    }
  }

  writeFileSync("public/models/presets.json", JSON.stringify(presets, null, 2));
  console.log(`wrote public/models/presets.json (${presets.length} presets)`);
}

main();
