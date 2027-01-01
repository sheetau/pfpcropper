## [PFP Cropper](https://sheetau.github.io/pfpcropper/)

![PFP Cropper preview](assets/previews/cropper.png)

Crop a square profile picture and see how it looks as a Discord avatar, a server icon, or an Instagram profile picture while you edit.

Drop, open, or paste an image. Drag to position the crop, then zoom, rotate, or flip it. Try a Discord avatar frame or adjust the corner radius. [View the crop controls](assets/previews/cropper-controls.png).

Shape shadows, midtones, and highlights with the RGB tone curve. Adjust saturation and warmth, or choose from 17 filters and fine-tune the strength.

Download your crop, copy it to the clipboard, or use **Open in ICO Converter** to turn it into an icon.

Use **W A S D** to move 10 pixels at a time, or hold **Shift** to move one pixel. **1–3** switches tabs. Undo with **Ctrl+Z** and redo with **Ctrl+Shift+Z**. Use **⌘** in place of **Ctrl** on Mac.

## [Image Editor](https://sheetau.github.io/pfpcropper/imageeditor/)

![Image Editor preview](assets/previews/editor.png)

Edit a single image at its original dimensions with the same filters, tone curve, saturation, and warmth controls as PFP Cropper. Download a PNG, copy it, or open it in Image Merger.

Drag across an uncropped image to select a region. Hold **Shift** to draw a square. Release to center the selection.

Scroll, pinch, or use **Z / X** to zoom the image when the crop frame is visible. When the frame is hidden, these gestures zoom only the preview. The **Image zoom** and **Preview zoom** sliders work independently.

Click the image or press **F** to show the crop frame. Drag an edge or corner to resize, or press **K** to choose an aspect ratio. Hold **Shift** to keep proportions, **Alt** to resize from the center, or both to scale all sides. Drag inside the frame with **Shift** to snap to the center or edges.

Drag anywhere outside the frame to rotate the image within it. Use **Q / E** for quarter turns. Press **Esc** during a drag to cancel it. Otherwise, click outside the frame or press **Esc** to hide it.

## [Image Merger](https://sheetau.github.io/pfpcropper/imagemerger/)

![Image Merger preview](assets/previews/merger.png)

Join images side by side or stack them vertically, keeping each image’s proportions. Drop files at the highlighted **+** or click **+** to choose files.

Click an image to edit it. Drag inside the white frame to pan, hold **Shift** to snap to the center or edges, and scroll or pinch to zoom. Drag a frame edge to crop without changing the image scale, or press **K** for preset ratios.

Use **R / L** to rotate, **H / V** to flip, **C** to center, or **Ctrl+D** to duplicate an image with its edits. **Shift+R** changes the strip orientation and **Shift+V** fits the strip to the screen.

Right-drag to move the entire strip freely. Press **Esc** to cancel a drag or clear the selection. Drag unselected images into order or press **M** to sort or reverse the sequence. Download the result as a PNG, copy it to the clipboard, or open it in Image Editor.

Use **Ctrl+Z** and **Ctrl+Shift+Z** to undo and redo edits, including changes to the image order.

For comics and scans, press **B** to read toward the left or **Shift+B** to read toward the right. Drag the book button vertically to change the number of images per spread, or horizontally to adjust the first spread.

## [ICO Converter](https://sheetau.github.io/pfpcropper/icoconverter/)

![ICO Converter preview](assets/previews/ico.png)

Drop, open, or paste an image. For vector logos, use an **SVG file** or paste **SVG code** directly.

Choose any combination of 16, 20, 24, 32, 48, 64, 128, and 256 pixels. Preview each size at actual resolution, then press **Ctrl+S** to download one 32-bit ICO file with transparency.

Drag across sizes to select or deselect a range. The converter remembers your selection in this browser. Use **Ctrl+Z** to undo edits or image replacements and **Ctrl+Shift+Z** to redo them.

Adjust **Scale** to add padding or crop around the center. **Fit** shows the whole image, **Cover** fills the square, and **Fit to circle** scales the artwork to a circular guide. An exclamation mark flags sizes that require enlarging a raster image.

The button next to **Download ICO** shows the current mode. The stepped line means **Detail** (default) and the curve means **Smooth**.

## Color filters

The site runs all filters locally in your browser. Sixteen presets use color data supplied with Adobe Photoshop. M2 is an independent preset. See the [third-party notices](shared/licenses/adobe-lut-NOTICE.txt). No separate license to reuse the included tables is granted.

The renderer is built separately from private assets. For local development, place the compiled module at `../color-assets/dist/colors.wasm` before running `npm run dev`. The public checkout alone supports editing without the filter presets. GitHub Actions builds and verifies the renderer on pushes to `main`, then publishes only the site and compiled module.
