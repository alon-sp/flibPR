# Sweep Graphics Library

A 2D graphics library for JavaScript that draws by sweeping and shading, not by filling outlines.

You choose an area of the plane by moving a profile curve along a path curve. Every point in that area gets two local coordinates, `f` along the profile and `p` along the path. A function you write receives those coordinates together with the current color and returns the next color. Because the function knows where it is inside the area, it can draw gradients, stripes, borders and textures that follow the shape of the area.

The library has no dependencies. It is plain ES modules, so it runs in a browser and in Node.

> **Status.** Version 0.1. Property and helper names other than `canvas`, `shape`, `id`, `transform`, `regions`, `stamps`, `mask`, `invert`, `path` and `profile` are working names and can change.

## Contents

- [Try it in VS Code](#try-it-in-vs-code)
- [Project layout](#project-layout)
- [Core ideas](#core-ideas)
- [Quick example](#quick-example)
- [Concepts](#concepts)
- [Conventions](#conventions)
- [Transforms](#transforms)
- [Deferred values](#deferred-values)
- [Render options and results](#render-options-and-results)
- [How rendering works](#how-rendering-works)
- [Errors](#errors)
- [Tests](#tests)

## Try it in VS Code

1. Open this folder in VS Code and install the **Live Preview** extension from Microsoft.
2. Right click `index.html` and choose **Show Preview**. This opens the page in a preview tab. Choosing **Show Preview (Internal Browser)** or opening the address in your own browser also works.
3. Edit `scene.js` and save. Live Preview reloads the page and the scene is drawn again. The page shows the size of the canvas and the render time.
4. The drop down above the canvas switches between your `scene.js` and the examples in `examples/scenes.js`.

Errors thrown by the library, for example a closed path that does not close, appear in a red box under the canvas with the message and the stack.

Modules need a web server, so opening `index.html` as a `file://` address does not work. Live Preview provides the server.

## Project layout

```
index.html           the Live Preview page
scene.js             your playground, edit this file
examples/scenes.js   ring, gradient, ribbon, badge, related, star
src/index.js         the public entry point
src/matrix.js        3 by 3 column-major matrix helpers
src/curves.js        polycurves and the segment shorthands
src/region.js        region checks
src/raster.js        turns a region into inside pixels with f and p
src/render.js        evaluate() and render()
src/surface.js       pixel storage
src/browser.js       drawSurface() and renderToCanvas()
src/colors.js        optional color helpers
src/resolve.js       callable values
test/                Node tests and a small PNG writer
```

## Core ideas

- **Everything lives in cartesian space.** Shapes, regions and operations never use pixel coordinates. The plane is laid over a canvas, which is only a destination.
- **A shape is a description.** It can be built and evaluated without any canvas. Only applying stamps to a canvas needs one.
- **Order of definition is order of drawing.** Shapes are drawn in array order, and the stamps of a shape in the order they are listed.
- **A property is a value or a callable object.** A callable object is called when the value is needed, so relationships between variables are kept.

## Quick example

This draws a ring in which the hue follows `p` and the lightness follows `f`, with a square notch cut out of it.

```js
import {
  render, renderToCanvas,
  circle, line, rectangle, translate, rotate, hsl,
} from './src/index.js';

const input = {
  canvas: {
    pixelWidth: 500, pixelHeight: 500,  // size in pixels
    width: 100, height: 100,            // size in cartesian units
  },
  shapes: [
    {
      id: 'ring',
      stamps: [
        {
          // operation(f, p, c, id) returns the next color [r, g, b, a], each from 0 to 1.
          operation: (f, p, c, id) =>
            hsl((p / (2 * Math.PI * 35)) * 360, 0.8, 0.35 + 0.3 * (f / 10)),
          regions: [
            {
              id: 'band',
              path: circle(35),
              // v is the offset to the left of the path, so -5 to 5 covers radius 30 to 40.
              profile: { segments: [line([0, -5], [0, 5])] },
            },
          ],
          mask: {
            invert: false,
            regions: [{ id: 'notch', path: rectangle(30, -5, 10, 10) }],
          },
        },
      ],
    },
  ],
};

const surface = render(input);                       // a Surface, works in Node too
renderToCanvas(input, document.querySelector('canvas'));  // in a browser
```

The profile is a 10 unit line that stands at a right angle to the path. Sweeping it around the circle of radius 35 covers the ring between radius 30 and radius 40. In this region `f` is the distance from the inner edge, because the profile starts at an offset of `-5`, and `p` is the distance around the ring. The mask removes the square from the area that the operation reaches.

The input can name its shapes `shapes` or `shape`, and the value can be an array or a single shape.

## Concepts

### Canvas

```js
{ pixelWidth, pixelHeight, width, height, background }
```

A canvas is a destination for stamp operations. It has a pixel size (whole numbers) and a cartesian size, and all four are required. `background` is optional and defaults to `[1, 1, 1, 0]`. The plane is laid over the canvas with its origin at the center. Pixels use the default canvas layout, with the origin at the top left corner, columns increasing to the right and rows increasing downward. The plane itself uses the standard cartesian layout, with x to the right and y upward.

### Polycurve

A polycurve is `{ closed, segments }`, or just an array of segments. A segment is one of these types.

| Type | Properties | Description |
| --- | --- | --- |
| `line` | `from`, `to` | A straight line from a start point to an end point |
| `vector` | `delta` | A displacement |
| `bezier` | `p0`, `p1`, `p2`, `p3` | A cubic Bezier with a start point, two control points and an end point |
| `hermite` | `p0`, `p1`, `m0`, `m1` | A cubic Hermite with a start point, an end point, a start tangent and an end tangent |
| `arc` | `center`, `radius`, `startAngle`, `sweep` | An arc with a signed sweep angle in radians |

Shorthand builders produce these objects. They are `line(from, to)`, `vector(dx, dy)`, `bezier(p0, p1, p2, p3)`, `hermite(p0, p1, m0, m1)` and `arc(center, radius, startAngle, sweep)`. There are also builders for whole polycurves. They are `polyline(points)`, `polygon(points)`, `rectangle(x, y, width, height)` and `circle(radius, center)`.

A segment describes its own shape and does not decide where it sits. Every segment after the first is translated so that its first point meets the end of the previous segment, so only the first segment fixes where the curve is. A first segment with no position of its own, such as a vector, starts at the origin of the space it is written in. At a corner the tangent comes from the later segment. A closed polycurve must end where it starts.

### Region

A region is an area of the plane. Its geometry is written in its own space, and its `transform` places it inside its shape. There are two kinds.

**Sweep region.** It has a `path`, a `profile` and an optional `initialFrame`.

- The path is a polycurve, open or closed.
- The sweep frame at distance `p` along the path has its origin on the path and its x axis along the path tangent. Its y axis is the tangent turned 90 degrees counterclockwise. The frame is carried along the path by parallel transport, so it turns with the tangent.
- The profile is a polycurve written in the sweep frame, and `f` is the distance along it.
- A point of the region is the path point at `p` plus the profile point at `f`, expressed in the frame at `p`.
- The initial frame is written `{ x: [x, y], y: [x, y] }`. Its origin is always the start of the path, so only its axes are given. Its x axis must be the tangent at the start. If its y axis points to the right of the tangent, the profile is mirrored.
- The tangent at the start comes from the path velocity at its start. If that is zero the acceleration is used, and if that is also zero the positive x direction is used.

**Path-only region.** It has only a closed path and no profile. The region is the area inside the path, using the non-zero winding rule. There is no sweep, so the operation receives `NaN` for both `f` and `p`.

### Operation

```js
operation(f, p, c, id) // returns the next color at the point, as [r, g, b, a]
```

| Parameter | Meaning |
| --- | --- |
| `f` | The f coordinate of the point along the profile, or `NaN` for a path-only region |
| `p` | The p coordinate of the point along the path, or `NaN` for a path-only region |
| `c` | The color at the point, as a new array of four numbers from 0 to 1 |
| `id` | The id of the region, or its index in the stamp's region list when it has no id |

The operation works in cartesian space and never receives pixel coordinates. It is called once for each pixel that the stamp reaches in a region, with the `f` and `p` of the center of that pixel. The returned color must be an array of four finite numbers. Region ids do not have to be unique, but unique ids are recommended.

### Stamp and mask

A stamp has an `operation`, one or more `regions` and an optional `mask`.

A mask is `{ regions, invert }`. The flag `invert` is false when not given. Mask regions are defined like stamp regions. A mask has no color and no operation. It only decides which parts of the stamp regions the operation reaches. Let S be the area of the stamp regions and M the area of the mask regions.

| Mask | Area the operation reaches |
| --- | --- |
| No mask | S |
| `invert: false` | S without M, so the mask cuts its overlap out of the stamp |
| `invert: true` | The overlap of S and M, so only the part under the mask remains |

Cutting only removes area. A point that remains keeps the `f`, `p` and `id` of its own stamp region. Stamp regions do not cut each other, so a pixel in two stamp regions is visited once for each region. Mask regions use the transform of the shape that holds the stamp.

### Shape

A shape has an `id`, a `transform` and an ordered list of `stamps`. The `id` is optional and defaults to `shape-<index>`. Shapes are drawn in array order, and a later stamp sees the colors left by earlier stamps.

## Conventions

- x increases to the right and y increases upward. Angles are in radians and positive counterclockwise.
- `f` and `p` are arc lengths measured in cartesian units.
- A color is an array of four numbers, `[r, g, b, a]`, each from 0 to 1. The default pixel is `[1, 1, 1, 0]`.
- Pixel `(i, j)` has its center at the position below.

```
x = -W / 2 + (i + 0.5) * W / pixelWidth
y =  H / 2 - (j + 0.5) * H / pixelHeight
```

## Transforms

A transform is a 3 by 3 matrix written as an array of nine numbers in column-major order, like the transform of HTML. The array `[a, b, 0, c, d, 0, e, f, 1]` has the same meaning as `matrix(a, b, c, d, e, f)` in HTML, so `e` and `f` are the translation. The identity is `[1, 0, 0, 0, 1, 0, 0, 0, 1]`.

A point of a region reaches the plane through the product of the shape matrix and the region matrix. These helpers are provided.

| Helper | Result |
| --- | --- |
| `identity()` | The identity matrix |
| `translate(tx, ty)` | A translation |
| `rotate(angle)` | A rotation about the origin, counterclockwise, with the angle in radians |
| `scale(sx, sy)` | A scale about the origin. `sy` defaults to `sx` |
| `multiply(m2, m1)` | The matrix that applies `m1` first and `m2` second |
| `invert(m)` | The inverse matrix. Throws when there is none |
| `apply(m, x, y)` | The point `[x, y]` that the matrix maps `(x, y)` to |

## Deferred values

Any property value is either an actual value or a callable object that takes no arguments and returns the value. The returned value is interpreted exactly as it would have been if it had been given when the object was built. Nothing is cached. A callable object is a way to ask for a value whenever it is needed, so it follows its sources whenever they change.

```js
const a = { x: 3, y: 4 };
const b = [() => 2 * a.x, () => a.y];
// Resolving b gives [6, 4], and it gives new numbers if a changes.
```

`render` and `evaluate` call the callable objects found anywhere in the input each time they run. The one function that is never called this way is an `operation`, because an operation is a function by nature. Callable objects that depend on each other in a cycle are an error. Deferred values affect values only, and the order of drawing still comes from the order of definition.

A region can be reused by copying it when the input is built, or through a callable object that returns it. The playground has a `related` example that moves three circles from one object.

## Render options and results

```js
render(input, options)            // returns a Surface
evaluate(input)                   // checks the input and returns the plain model, no canvas needed
renderToCanvas(input, canvasEl, options)  // browser, returns { surface, timeMs }
drawSurface(surface, canvasEl)    // browser
```

| Option | Default | Meaning |
| --- | --- | --- |
| `supersample` | 4 | Subpixels per side used to measure how much of a pixel is inside a region |
| `quality` | 0.5 | Step of the sampling as a fraction of the smaller pixel side |
| `maxSamples` | 6000000 | Limit on the samples of one region. The step widens when it is exceeded |

A `Surface` has `width`, `height`, `data` (a `Float32Array` of RGBA in rows from the top), `get(i, j)`, `set(i, j, color)`, `toRGBA8()` and `toImageData()`.

Optional color helpers are `rgba`, `mix`, `over`, `hsl` and `smoothstep`.

## How rendering works

The library describes one way to transfer a stamp to a canvas, and this implementation follows it. Any other approach is acceptable as long as the meaning stays the same. For each stamp the renderer does the following.

1. Place the regions of the stamp and of its mask in the plane, applying the region matrix and then the matrix of the shape that contains the stamp.
2. Lay the plane over the canvas with its origin at the center of the canvas.
3. Convert each polycurve to samples, with steps of at most half a pixel.
4. Decide which pixels are inside each region. A pixel is inside when at least half of its area is inside the region. This is measured with a grid of subpixels.
5. For a sweep region, find the `f` and `p` of each inside pixel as the pair whose point is nearest to the center of the pixel. For a path-only region, `f` and `p` are `NaN`.
6. Compare the pixels of each stamp region with the pixels of the mask regions, which splits them into shared pixels and pixels that are not shared.
7. Choose the group. With no mask, use all pixels. With `invert: false`, use the pixels that are not shared. With `invert: true`, use the shared pixels.
8. For every pixel in the chosen group, call the operation once, in row order, and store the color it returns.

Where a sweep folds over itself so that two pairs reach the same pixel center, the pair with the smaller `p` is used, then the smaller `f`.

## Errors

Invalid input makes the library throw a `SweepError` with a clear message. This covers a region with no profile and an open path, a zero-length curve, a closed polycurve that does not end where it starts, an empty region list, a matrix that is not nine finite numbers, an operation that returns something other than four finite numbers, and a cycle in deferred values.

## Tests

```
npm test
```

runs the Node tests in `test/library.test.js`. They check matrices, curve lengths, the area of a swept ring against its analytic area, the `f` and `p` stored for each pixel against the analytic position, mask rules, once per pixel calls, region ids, orientation, mirrored frames, deferred values and errors. Running `node test/render-examples.js` writes PNG images of the examples to a folder named `out`.
