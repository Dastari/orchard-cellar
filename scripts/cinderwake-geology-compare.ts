/** Run with tsx and one or more daylight PNGs. The mask is a visual review aid,
 * not a pass/fail gate. It also includes some masonry and shaded props. */
import { createCanvas, loadImage } from "@napi-rs/canvas";

async function daylight(file: string) {
  const image = await loadImage(file);
  const context = createCanvas(image.width, image.height).getContext("2d");
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  const histogram = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!,
      g = data[i + 1]!,
      b = data[i + 2]!;
    if (
      data[i + 3] !== 255 ||
      r < 16 ||
      r > 132 ||
      g > r + 6 ||
      g > b ||
      b > r + 36 ||
      r > g + 30
    )
      continue;
    const luma = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    histogram[luma] = histogram[luma]! + 1;
    count++;
  }
  if (!count) throw Error("No opaque plum-grey pixels in " + file);
  const percentiles = Object.fromEntries(
    [10, 25, 50, 75, 90].map((p) => {
      let cumulative = 0;
      const luma = histogram.findIndex(
        (n) => (cumulative += n) * 100 >= p * count,
      );
      return ["p" + p, luma];
    }),
  );
  return { file, count, ...percentiles };
}

if (process.argv.length < 3) throw Error("Provide daylight PNGs to compare");
for (const file of process.argv.slice(2))
  console.log(JSON.stringify(await daylight(file)));
