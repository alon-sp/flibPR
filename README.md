# Sweep Graphics Library

A 2D graphics library for JavaScript that draws by sweeping and shading, not by filling outlines.

You choose an area of the plane by moving a profile curve along a path curve. Every point in that area gets two local coordinates, `f` along the profile and `p` along the path. A function you write receives those coordinates together with the current color and returns the next color. Because the function knows where it is inside the area, it can draw gradients, stripes, borders and textures that follow the shape of the area.

> **Status.** This document describes the design of the library. Property and helper names other than `canvas`, `shape`, `id`, `transform`, `regions`, `stamps`, `mask`, `invert`, `path` and `profile` are working names and can change.

## Contents

- [Core ideas](#core-ideas)
- [Quick example](#quick-example)
- [Concepts](#concepts)
- [Conventions](#conventions)
- [Transforms](#transforms)
- [Deferred values](#deferred-values)
- [How rendering works](#how-rendering-works)
- [Errors](#errors)

## Core ideas

- **Everything lives in cartesian space.** Shapes, regions and operations never use pixel coordinates. The plane is laid over a canvas, which is only a destination.
- **A shape is a description.** It can be built and evaluated without any canvas. Only applying stamps to a canvas needs one.
- **Order of definition is order of drawing.** Shapes are drawn in array order, and the stamps of a shape in the order they are listed.
- **A property is a value or a callable object.** A callable object is called when the value is needed, so relationships between variables are kept.

## Quick example

This draws a ring with dark edges and a square notch cut out of it.

```js
// Polycurves. Each segment after the first is placed where the previous one ends.
const circle = {
  closed: true,
  segments: [{ type: 'arc', center: [0, 0], radius: 40, startAngle: 0, sweep: 2 * Math.PI }]
};
const line = {
  closed: false,
  segments: [{ type: 'line', from: [0, 0], to: [0, 10] }]
};
const square = {
  closed: true,
  segments: [
    { type: 'line', from: [35, -5], to: [45, -5] },
    { type: 'vector', delta: [0, 10] },
    { type: 'vector', delta: [-10, 0] },
    { type: 'vector', delta: [0, -10] }
  ]
};

const input = {
  canvas: {
    pixelWidth: 500, pixelHeight: 500,  // size in pixels
    width: 100, height: 100             // size in cartesian units
  },
  shape: [
    {
      id: 'ring',
      transform: identity(),
      stamps: [
        {
          // f, p, c (current color), id (region id)
          operation: (f, p, c, id) =>
            (f < 1 || f > 9) ? [0.1, 0.1, 0.1, 1] : [0.9, 0.7, 0.2, 1],
          regions: [
            { id: 'band', transform: translate(0, 0), path: circle, profile: line }
          ],
          mask: {
            invert: false,
            regions: [{ id: 'notch', path: square }]
          }
        }
      ]
    }
  ]
};
```

The profile is a 10 unit line that stands at a right angle to the path. Sweeping it around the circle covers the ring between radius 30 and radius 40. In this region `f` is the distance in from the outer edge, and `p` is the distance around the ring. The operation darkens the first and last unit of `f`, which gives the dark edges. The mask removes the square from the area that the operation reaches.

## Concepts

### Canvas

A canvas is a destination for stamp operations. It has a pixel size and a cartesian size, and both are required. The canvas is centered on the origin of the plane. Pixels use the default canvas layout, with the origin at the top left corner, columns increasing to the right and rows increasing downward. The plane itself uses the standard cartesian layout, with x to the right and y upward. A new canvas starts with every pixel set to `[1, 1, 1, 0]`.

### Polycurve

A polycurve is an ordered list of segments, and it is open or closed. A segment is one of these types.

| Type | Description |
| --- | --- |
| line | A straight line from a start point to an end point |
| vector | A displacement |
| cubic Bezier | A start point, two control points and an end point |
| cubic Hermite | A start point, an end point, a start tangent and an end tangent |
| arc | A center, a radius, a start angle and a signed sweep angle |

A segment describes its own shape and does not decide where it sits. Every segment after the first is translated so that its first point meets the end of the previous segment, so only the first segment fixes where the curve is. A first segment with no position of its own, such as a vector, starts at the origin of the space it is written in.

### Region

A region is an area of the plane. Its geometry is written in its own space, and its transform places it inside its shape. There are two kinds.

**Sweep region.** It has a path, a profile and an optional initial frame.

- The path is a polycurve, open or closed.
- The sweep frame at distance `p` along the path has its origin on the path and its x axis along the path tangent. Its y axis is the tangent turned 90 degrees counterclockwise. The frame is carried along the path by parallel transport, so it turns with the tangent.
- The profile is an open polycurve written in the sweep frame, and `f` is the distance along it.
- A point of the region is the path point at `p` plus the profile point at `f`, expressed in the frame at `p`.
- The initial frame is optional. Its origin is always the start of the path, so only its axes are given, and its x axis must be the tangent at the start. If its y axis points to the right of the tangent, the profile is mirrored.
- The tangent at the start comes from the path velocity at its start. If that is zero, the acceleration is used, and if that is also zero the implementation chooses a direction.

**Path-only region.** It has only a closed path and no profile. The region is the area inside the path, using the non-zero winding rule. There is no sweep, so the operation receives `NaN` for both `f` and `p`.

### Operation

An operation is a function with this signature.

```js
operation(f, p, c, id) // returns the next color at the point, as [r, g, b, a]
```

| Parameter | Meaning |
| --- | --- |
| `f` | The f coordinate of the point along the profile, or `NaN` for a path-only region |
| `p` | The p coordinate of the point along the path, or `NaN` for a path-only region |
| `c` | The color at the point, as an array of four numbers from 0 to 1 |
| `id` | The id string of the region, or its index in the stamp's region list when it has no id string |

The operation works in cartesian space and never receives pixel coordinates. It is called once for each pixel that the stamp reaches in a region, with the `f` and `p` of the center of that pixel. Region ids do not have to be unique, but unique ids are recommended.

### Stamp and mask

A stamp applies one operation to one or more regions, and it can carry a mask.

A mask is a list of regions plus an `invert` flag, which is false when not given. Mask regions are defined like stamp regions. A region written elsewhere can be reused by copying it or through a callable object. A mask has no color and no operation. It only decides which parts of the stamp regions the operation reaches. Let S be the area of the stamp regions and M the area of the mask regions.

| Mask | Area the operation reaches |
| --- | --- |
| No mask | S |
| `invert: false` | S without M, so the mask cuts its overlap out of the stamp |
| `invert: true` | The overlap of S and M, so only the part under the mask remains |

Cutting only removes area. A point that remains keeps the `f`, `p` and `id` of its own stamp region.

### Shape

A shape has an `id`, a `transform` and an ordered list of `stamps`. Shapes are drawn in array order, and a later stamp sees the colors left by earlier stamps.

## Conventions

- x increases to the right and y increases upward. Angles are in radians and positive counterclockwise.
- `f` and `p` are arc lengths measured in cartesian units.
- A color is an array of four numbers, `[r, g, b, a]`, each from 0 to 1.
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
| `scale(sx, sy)` | A scale about the origin |
| `multiply(m2, m1)` | The matrix that applies `m1` first and `m2` second |
| `invert(m)` | The inverse matrix |
| `apply(m, x, y)` | The point that the matrix maps `(x, y)` to |

## Deferred values

Any property value is either an actual value or a callable object that takes no arguments and returns the value. The library calls the object when the value is needed, and nothing is evaluated while the input object is being built. The returned value is interpreted exactly as it would have been if it had been given when the object was built. A callable object is a way to ask for a value whenever it is needed, instead of hard coding or caching it, so a deferred value follows its sources whenever they change.

The main goal is to keep relationships between variables. For example, with two position properties `a` and `b`, the second can follow the first.

```js
const a = { x: 3, y: 4 };
const b = [() => 2 * a.x, () => a.y];
// Resolving b gives [6, 4], and it gives new numbers if a changes.
```

Callable objects that depend on each other in a cycle are an error. Deferred values affect values only, and the order of drawing still comes from the order of definition.

A region can be reused by copying it when the input is built, or through a deferred value that returns it.

## How rendering works

The library describes one way to transfer a stamp to a canvas. Any other approach is acceptable as long as the meaning stays the same. For each stamp the renderer does the following.

1. Place the regions of the stamp and of its mask in the plane, applying the region matrix and then the matrix of the shape that contains the stamp.
2. Lay the plane over the canvas with its origin at the center of the canvas.
3. Convert each polycurve to a polyline, with steps of at most half a pixel.
4. Decide which pixels are inside each region. A pixel is inside when at least half of its area is inside the region.
5. For a sweep region, find the `f` and `p` of each inside pixel by inverting the sweep at the center of the pixel, which gives the pair whose point is nearest to that center. For a path-only region, `f` and `p` are `NaN`.
6. Compare the pixels of each stamp region with the pixels of the mask regions, which splits them into shared pixels and pixels that are not shared.
7. Choose the group. With no mask, use all pixels. With `invert: false`, use the pixels that are not shared. With `invert: true`, use the shared pixels.
8. For every pixel in the chosen group, call the operation once and store the color it returns.

## Errors

Invalid input makes the library throw an error with a clear message. This covers a region with no profile and an open path, a zero-length curve, an empty region list, and a cycle in deferred values.
