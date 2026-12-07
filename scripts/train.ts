import "./shim-node-util"; // must come before tfjs-node (Node 24 fix)
import * as tf from "@tensorflow/tfjs-node";
import { readFileSync } from "fs";
import { Dataset, moveToSample } from "@/lib/env";

async function main() {
  // 1. load the saved moves and rebuild model-ready samples
  const ds: Dataset = JSON.parse(readFileSync("data/transitions.json", "utf8"));
  const samples = ds.moves.map((m) => moveToSample(ds, m));

  // 2. stack into tensors: [N, 76] inputs, [N, 36] targets
  const inputs = tf.tensor2d(samples.map((s) => s.input));
  const targets = tf.tensor2d(samples.map((s) => s.target));

  // 3. the model: 76 -> 128 -> 128 -> 36
  const model = tf.sequential();
  model.add(
    tf.layers.dense({ inputShape: [76], units: 128, activation: "relu" }),
  );
  model.add(tf.layers.dense({ units: 128, activation: "relu" }));
  model.add(tf.layers.dense({ units: 36, activation: "softmax" }));

  model.compile({
    optimizer: tf.train.adam(0.001),
    loss: "categoricalCrossentropy",
    metrics: ["accuracy"],
  });

  // 4. train
  await model.fit(inputs, targets, {
    epochs: 20,
    batchSize: 256,
    validationSplit: 0.1,
    callbacks: {
      onEpochEnd: (epoch, logs) =>
        console.log(
          `epoch ${epoch + 1}: loss=${logs?.loss.toFixed(4)} acc=${logs?.acc.toFixed(4)} ` +
            `val_loss=${logs?.val_loss.toFixed(4)} val_acc=${logs?.val_acc.toFixed(4)}`,
        ),
    },
  });

  // 5. save for the browser
  await model.save("file://./public/model");
  console.log("saved to public/model");
}

main();
