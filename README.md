# Depth Parallax

Turn one photo into a 3D camera-move clip (like iPhone Spatial Scenes) and export an Instagram-ready MP4: 9:16, 4:5, 1:1 or 16:9.

Everything runs in your browser. Photos never leave your device; the only downloads are the AI models (depth from Hugging Face, the fill model from this site).

Works best in Chrome or Edge on a desktop or tablet, and in Safari on iPad. On a tablet, use **Add to Home Screen** to install it.

## Develop

```
npm install
npm run dev
npm test
```

## Models

- Depth: Depth Anything V2 Small (onnx-community/depth-anything-v2-small), loaded at runtime from Hugging Face.
- Fill: `public/models/migan.onnx` is MI-GAN pipeline v2 from huggingface.co/andraniksargsyan/migan (see that page for its license).
