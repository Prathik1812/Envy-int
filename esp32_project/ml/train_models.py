"""Train a real, gradient-trained 1D-CNN per hazard group and export INT8 TFLite.

This replaces the earlier version, which used fixed (untrained) convolution
kernels with only a logistic-regression head trained on top. Here the
convolution weights themselves are learned via backpropagation using
TensorFlow/Keras, then the model is quantized to INT8 and exported to
TensorFlow Lite so it can run on-device with tflite-runtime.

Requires: tensorflow (CPU build is fine for training on a laptop).
    pip install tensorflow
"""
import argparse
from pathlib import Path
import numpy as np
import tensorflow as tf
from data_synth import GENERATORS, WINDOW

def build_model(n_features):
    inputs = tf.keras.Input(shape=(WINDOW, n_features))
    x = tf.keras.layers.Conv1D(8, 5, activation="relu", padding="same")(inputs)
    x = tf.keras.layers.Conv1D(8, 5, activation="relu", padding="same")(x)
    x = tf.keras.layers.GlobalMaxPooling1D()(x)
    x = tf.keras.layers.Dense(8, activation="relu")(x)
    outputs = tf.keras.layers.Dense(1, activation="sigmoid")(x)
    model = tf.keras.Model(inputs, outputs)
    model.compile(optimizer="adam", loss="binary_crossentropy", metrics=["accuracy"])
    return model

def quantize_and_export(model, x_train, out_path):
    def representative_dataset():
        for i in range(min(200, len(x_train))):
            yield [x_train[i:i+1].astype(np.float32)]
    converter = tf.lite.TFLiteConverter.from_keras_model(model)
    converter.optimizations = [tf.lite.Optimize.DEFAULT]
    converter.representative_dataset = representative_dataset
    converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
    converter.inference_input_type = tf.float32   # keep float I/O, INT8 internals
    converter.inference_output_type = tf.float32
    # Force per-TENSOR (not per-channel) weight quantization on Conv layers.
    # TF defaults Conv1D/Conv2D quantization to per-channel (one scale per
    # output filter), which the Arduino TensorFlowLite_ESP32 port mis-parses,
    # corrupting adjacent arena memory. That corruption doesn't show up
    # immediately -- it surfaces later as garbage input_zp/output_zp values
    # in unrelated ops like REDUCE_MAX. Disabling per-channel here avoids it.
    converter._experimental_disable_per_channel = True
    try:
        tflite_model = converter.convert()
    except Exception as exc:
        print(f"  full-INT8 conversion failed ({exc}); falling back to dynamic-range quantization")
        converter2 = tf.lite.TFLiteConverter.from_keras_model(model)
        converter2.optimizations = [tf.lite.Optimize.DEFAULT]
        tflite_model = converter2.convert()
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(tflite_model)
    return len(tflite_model)

def train_one(hazard, samples, epochs, out_dir, seed):
    gen = GENERATORS[hazard]
    x, y = gen(samples, seed=seed)
    n_features = x.shape[-1]
    # Fixed, dataset-wide normalization (NOT per-window). Per-window mean
    # subtraction was tried first and silently erased any hazard signal that
    # shows up as a constant offset across a window (e.g. a sustained PM2.5
    # rise) rather than a within-window shape change (e.g. a flood ramp) —
    # it collapsed the "air" model to near-random (56% val accuracy) before
    # this fix. The fixed mean/std below is computed once on training data
    # and saved alongside the model so edge inference uses the identical
    # transform.
    mean = x.reshape(-1, n_features).mean(axis=0)
    std = np.maximum(x.reshape(-1, n_features).std(axis=0), 1e-3)
    x = (x - mean) / std
    split = int(len(x) * 0.8)
    model = build_model(n_features)
    model.fit(x[:split], y[:split], epochs=epochs, batch_size=32, verbose=0,
              validation_data=(x[split:], y[split:]))
    loss, acc = model.evaluate(x[split:], y[split:], verbose=0)
    print(f"[{hazard}] val_accuracy={acc:.4f} val_loss={loss:.4f} features={n_features}")
    out_path = Path(out_dir) / f"{hazard}_cnn_int8.tflite"
    size = quantize_and_export(model, x[:split], out_path)
    scale_path = Path(out_dir) / f"{hazard}_scale.json"
    import json
    scale_path.write_text(json.dumps({
        "mean": mean.tolist(), "std": std.tolist(),
        "window": WINDOW, "n_features": n_features,
    }))
    print(f"[{hazard}] saved {out_path} ({size/1024:.1f} KB) + {scale_path.name}")
    return acc

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--samples", type=int, default=3000)
    ap.add_argument("--epochs", type=int, default=25)
    ap.add_argument("--out-dir", default="../models")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--hazards", nargs="+", default=list(GENERATORS.keys()))
    args = ap.parse_args()
    results = {}
    for hazard in args.hazards:
        results[hazard] = train_one(hazard, args.samples, args.epochs, args.out_dir, args.seed)
    print("\nSummary (validation accuracy on synthetic data — NOT a guarantee on real sensor data):")
    for h, a in results.items():
        print(f"  {h}: {a:.4f}")
