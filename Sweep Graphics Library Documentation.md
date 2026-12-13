# Sweep Graphics Library Documentation

Dec 10, 2026 · @Evans

## Overview

This JavaScript library describes 2D graphics purely in cartesian space. It chooses areas of the plane and runs a small function at every point in them, instead of filling outlines with a color. A canvas is one destination for the result, and the same description can be applied to other targets.

The area is made by sweeping a profile curve along a path curve. Every point in the swept area gets two local coordinates, f along the profile and p along the path. A user-written operation receives those coordinates together with the color at that point and returns the next color at that point. Because the operation sees where it is inside the area, it can draw gradients, stripes, borders and textures that follow the shape of the area.

The library has these main parts.

- **Canvas.** A destination for stamp operations, with a pixel size and a cartesian size.
- **Region.** An area of the plane, made by a sweep or bounded by a closed path, with its own transform.
- **Operation.** A function that takes f, p, the current color and a region id, and returns the next color at that point.
- **Stamp.** An operation applied to one or more regions, optionally cut by a mask.
- **Shape.** An ordered group of regions and stamps with one transform.
- **Renderer.** The part that applies stamps to a destination such as a canvas.

A shape is a description. It can be built and evaluated without any canvas, and only applying stamps to a destination needs one.

## How the pieces fit

&#91;embedded content: library structure · 6 parts\]

A renderer takes a canvas and an array of shapes. Each shape holds regions and stamps. A stamp applies one operation to some regions, and an optional mask uses regions of its own to cut them. The canvas is the destination that receives the result.

## Conventions and canvas

All geometry lives in one cartesian plane called the common space. The plane is laid over a canvas, which is a destination for stamp operations.

These conventions apply throughout the document. Where a convention was not stated by the library's author, it is marked as an assumption.

- x increases to the right and y increases upward. Angles are in radians and positive counterclockwise. This is the standard cartesian layout.
- f and p are arc lengths, measured in cartesian units.
- A color is an array of four numbers, r, g, b and a, and each runs from 0 to 1.
- A canvas has a pixel size of pw by ph pixels and a cartesian size of W by H cartesian units. Both are required.
- The canvas is centered on the origin of the common space, so it covers x from -W/2 to W/2 and y from -H/2 to H/2.
- The pixel grid uses the default canvas layout. Its origin is the top left corner, columns increase to the right and rows increase downward, and both start at 0.
- Pixels may be non-square, which happens when W/pw differs from H/ph.
- A new canvas starts with every pixel set to the color 1, 1, 1, 0, which is transparent white.

The center of pixel (i, j) in the common space is given by the formulas below.

```latex
x_i = -\frac{W}{2} + \left(i + \tfrac{1}{2}\right)\frac{W}{p_w}

y_j = \frac{H}{2} - \left(j + \tfrac{1}{2}\right)\frac{H}{p_h}
```

For now the canvas is the only destination. Operations never use pixel coordinates, so other destinations can be added later.

## Curves and transforms

### Polycurve

A polycurve is an ordered list of segments in which each segment starts where the previous one ends. It is closed when the last segment ends where the first one starts. Profiles and paths are polycurves.

An implementation must be able to answer these questions about any polycurve.

- What is its total length L, measured as arc length.
- What is the point at distance s from the start, for s from 0 to L.
- What is the unit tangent vector at distance s.
- What are its first and second derivatives at the start, which are used only to find a default direction for a sweep.
- What polyline approximates it when no segment is allowed to deviate or step more than a given distance. This is used when drawing to a canvas.

A polycurve is built from segments, and each segment is one of five types. These are line, vector, cubic Bezier, cubic Hermite and arc.

A segment describes its own shape and does not decide where it sits. The code that interprets a polycurve places every segment after the first by translating it, so that its first point lies on the end of the previous segment. For example, an arc is written with its center at the origin, and it is translated so that its first point meets the end of the previous segment. Only the first segment is used where it is written, so it alone fixes where the curve sits. A first segment that has no position of its own, such as a vector, starts at the origin of the space it is written in.

The parameters of each segment type are listed in the decisions table at the end.

When the tangent jumps at a corner, the tangent at distance s is taken from the segment that contains s, and a corner shared by two segments belongs to the later one. (Assumption)

### Transform

A transform places something inside its parent space. It is a 3 by 3 matrix for points in two dimensions, written as an array of nine numbers in column-major order, like the transform of HTML. A transform that is not given is the identity.

The array \[a, b, 0, c, d, 0, e, f, 1\] is the matrix below. The numbers a, b, c, d, e and f have the same meaning as in the matrix(a, b, c, d, e, f) transform of HTML, so e and f are the translation. A point (x, y) is written as the column (x, y, 1), and it is mapped to the point (a x + c y + e, b x + d y + f).

```latex
\begin{pmatrix} a & c & e \\ b & d & f \\ 0 & 0 & 1 \end{pmatrix}
```

Matrices combine by multiplication. The matrix that applies M1 first and M2 second is the product M2 times M1. The identity matrix is \[1, 0, 0, 0, 1, 0, 0, 0, 1\].

The library provides helpers for working with transforms. The names are working names.

- identity() returns the identity matrix.
- translate(tx, ty) returns a translation.
- rotate(angle) returns a rotation about the origin, with the angle in radians and counterclockwise in the cartesian plane.
- scale(sx, sy) returns a scale about the origin.
- multiply(m2, m1) returns the matrix that applies m1 first and m2 second.
- invert(m) returns the inverse matrix.
- apply(m, x, y) returns the point that the matrix maps (x, y) to.

Both shapes and regions have a transform.

- The transform of a shape is defined with respect to the common space.
- The transform of a region is defined with respect to the shape that contains it.
- A point written in a region's own space reaches the common space when it is multiplied by the region matrix and then by the shape matrix, which is the same as multiplying it by the product of the shape matrix and the region matrix.

## Regions

A region is an area of the plane. Its geometry is written in the region's own space and is placed in the common space by the region transform followed by the shape transform. A region is one of two kinds.

### Sweep region

A sweep region has a profile, a path and an optional initial frame.

- The path is a polycurve in the region's own space. It can be open or closed.
- At path distance p, P(p) is the point on the path and T(p) is the unit tangent. N(p) is the unit vector perpendicular to T(p), found by turning T(p) 90 degrees counterclockwise.
- The sweep frame at distance p has its origin at P(p), its x axis along T(p) and its y axis along N(p).
- The profile is an open polycurve written in the sweep frame. A profile point is written (u, v), where u is measured along the x axis and v along the y axis of the frame.
- Lf is the length of the profile and Lp is the length of the path.

The region is the set of points S(f, p) for every f from 0 to Lf and every p from 0 to Lp. Here (u(f), v(f)) is the profile point at distance f along the profile.

```latex
S(f,p) = P(p) + u(f)\,T(p) + v(f)\,N(p)
```

The frame is carried along the path by parallel transport. In the plane this means that the frame turns with the tangent, so its x axis is the tangent at every point. The profile is placed in this frame and evaluated at every point of the path.

The user can give an initial frame. Its origin is always the start of the path, so only its axes are given, and its x axis must be the tangent at the start of the path. If its y axis points to the right of the tangent and not to the left, the profile is mirrored, which means N(p) is T(p) turned 90 degrees clockwise.

The tangent at the start of the path comes from the path velocity at its start. When that is the zero vector, the acceleration at the start is used. When that is also zero, the implementation picks a direction, for example the positive x axis.

A straight profile from (0, 0) to (0, Lf) lies along the v axis, so it stands at a right angle to the path.

f and p are the local coordinates of the region. Each pair (f, p) gives exactly one point. When the library draws, the pixel decides which pair is computed, so a pixel always gets exactly one pair, even when the path folds over itself.

### Path-only region

A region with no profile has only a path, and that path must be closed. The region is the area inside the path, decided by the non-zero winding rule, and the path is not expected to cross itself. There is no sweep, so f and p have no meaning, and the operation receives NaN for both.

## Operations

An operation is a function that takes a point of a region, the color at that point and the id of the region, and returns the next color at that point.

```js
operation(f, p, c, id) // returns the next color at the point, as [r, g, b, a]
```

| Parameter | Meaning |
| --- | --- |
| f | The f coordinate of the current point along the f axis in cartesian space, or NaN for a path-only region |
| p | The p coordinate of the current point along the p axis in cartesian space, or NaN for a path-only region |
| c | The color at the current point, as an array of four numbers |
| id | The id of the region that the current point belongs to |

An operation works directly in cartesian space on continuous position values. It never receives pixel coordinates.

- The returned array becomes the color at that point, and it is the value of c for the next call that reaches the same point.
- An operation can replace the color, blend with it, tint it, or return it unchanged. It can shade by position, for example a gradient across the profile with f, stripes along the path with p, or different looks per region with id.
- An operation should depend only on its four arguments. The order of calls inside one region is not specified, so an operation must not rely on it.
- The operation is called once for each target element that the stamp reaches in a region. For a canvas this means once for each pixel, with the f and p of the center of that pixel.

A region id is the id string written on the region. A region without an id string is identified by its index in the stamp's region list. Id strings do not have to be unique, but it is recommended that they are, because an operation uses the id to tell regions apart.

## Stamps and masks

A stamp applies one operation to one or more regions, and it can carry a mask that cuts away parts of those regions.

| Part of a stamp | Required | Meaning |
| --- | --- | --- |
| operation | Yes | The function applied to the points of the stamp regions |
| regions | Yes | One or more regions that the operation is applied to |
| mask | No | A set of regions and an invert flag that cut the stamp regions |

A mask has a list of regions and an invert flag, which is false when not given. Mask regions are defined exactly like stamp regions. A region that is written elsewhere can be reused by copying it or through a callable object. A mask has no color and no operation. It only decides which points of the stamp regions the operation reaches.

All regions sit in the common space, so what matters is where they overlap. Let S be the area covered together by the stamp regions and M the area covered together by the mask regions. A part that is covered by several mask regions counts once. The area that the operation reaches is given below.

| Mask | Area the operation reaches |
| --- | --- |
| No mask | S |
| Invert false | S without M, so the mask cuts its overlap out of the stamp |
| Invert true | The overlap of S and M, so only the part under the mask remains |

Cutting only removes area. A point that remains keeps the f, p and id of the stamp region it belongs to. Stamp regions do not cut each other, so a point inside two stamp regions is visited once for each region.

## Shapes and draw order

A shape groups regions and stamps under one transform, and shapes are drawn in the order they appear in the shape array.

- Each shape has an id and a transform that places it in the common space.
- A shape holds an ordered list of stamps. The regions that its stamps and masks use are described in the input structure section.
- Drawing order depends only on definition order. Shapes are drawn in array order, and the stamps of a shape in the order they are listed. Within one stamp, regions are processed in the order they are listed.
- A later stamp sees the colors left by earlier stamps, because every operation receives the current color.
- A shape is a description. Its geometry can be built and evaluated without any canvas, and only applying stamps to a destination needs one.

## Input structure

The renderer takes one JavaScript object with a canvas property and a shape property. The layout below is a proposal. Only the names canvas, shape, id, transform, regions, stamps, mask, invert, path and profile come from the library's author. The other names are working names that can change.

```js
const input = {
  canvas: {
    pixelWidth: 500, pixelHeight: 500,  // pw and ph in pixels
    width: 100, height: 100             // W and H in cartesian units
  },
  shape: [
    {
      id: 'ring',
      transform: identity(),  // 3 by 3 matrix as an array of nine numbers, column-major
      stamps: [
        {
          operation: (f, p, c, id) => (f < 1 || f > 9) ? [0.1, 0.1, 0.1, 1] : [0.9, 0.7, 0.2, 1],
          regions: [
            {
              id: 'band',
              transform: translate(0, 0),  // relative to the containing shape
              path: circle,    // closed polycurve of radius 40 around the region origin
              profile: line    // open polycurve from (0, 0) to (0, 10) in the sweep frame
            }
          ],
          mask: {
            invert: false,
            regions: [ { id: 'notch', path: square } ]  // closed path, no profile
          }
        }
      ]
    }
  ]
};
```

- The shape property is an array, and its order is the draw order.
- Regions are written inside the regions list of a stamp or of a mask. A region can be reused either by copying it when the object is built or through a deferred value that returns it.
- A region has an optional id string, an optional transform, a path, and an optional profile and initialFrame. A region without a profile must have a closed path.
- Any property can be a plain value or a deferred value, as described in the next section.
- The circle, line and square above stand for polycurves. Their exact form depends on the segment types, which are listed in the decisions table at the end.

Invalid input makes the library throw an error with a clear message. This covers a region with no profile and an open path, a zero-length curve, an empty region list, and a cycle in deferred values.

## Deferred values

The main goal of defining a property in terms of other properties is to maintain a relationship between two or more variables. Deferring the evaluation of a value is the means to that goal and is not the goal itself.

- Any property can hold a plain value or a callable object, such as a function, that takes no arguments and returns the value. The library calls it when the value is actually needed. Nothing is evaluated while the root object, the shape property, is being constructed.
- When a callable object is called, it must return the expected value for that property. The value is then interpreted exactly as it would have been if it had been given when the object was built.
- A callable object is a way to ask for a value whenever it is needed, instead of hard coding or caching the value of the property.
- Values are not cached, so a deferred value follows its sources whenever they change.
- Deferred values work purely in cartesian space and need no canvas, no pixels and no drawing.
- Callable objects that depend on each other in a cycle are an error.
- Callable objects define values only. Draw order still comes from definition order.

```js
const a = { x: 3, y: 4 };
const b = [() => 2 * a.x, () => a.y];
// Resolving b gives [6, 4], and it gives new numbers if a changes.
```

## Rendering to a canvas

This section describes one way to transfer stamps to a canvas. It was chosen because it is easy to explain and easy to evaluate, since the polycurve of a region converts easily to a polyline at the resolution of the canvas. Any other approach is acceptable as long as the meaning stays the same. The meaning is that the operation is called once for each pixel that is inside the area it reaches, with the f and p of the center of that pixel, the current color of the pixel and the id of the region.

The renderer takes shapes in array order and stamps in the order they are listed. For each stamp it does the following. Let h be the smaller of the pixel width W/pw and the pixel height H/ph in cartesian units.

1. **Place.** Place every region of the stamp and every region of its mask in the common space. Apply the region transform and then the transform of the shape that contains the stamp. Every region of the stamp and of its mask is a region of that shape, because a region written elsewhere has been copied or returned by a callable object. After this step the plane holds only the regions of this stamp.
2. **Align.** Lay the plane over the canvas with its origin at the center of the canvas, so that pixel centers are as described in the conventions.
3. **Sample.** Convert each polycurve to a polyline with steps no longer than h divided by 2. For a sweep region, also create sample pairs (f, p), spaced closely enough that neighboring samples are no more than h divided by 2 apart in the common space. Each sample has a point S(f, p) in the common space.
4. **Decide which pixels are inside each region.** A pixel is inside a region when at least half of its area is inside the region, which includes a pixel that is completely inside. For a sweep region the area is estimated from the outline of the swept area, built from the samples. For a path-only region it is found from the polygon of the path.
5. **Find f and p for each pixel.** For a sweep region, invert the sweep at the center of the pixel, which means finding the pair (f, p) whose point S(f, p) is nearest to that center. When the center is inside the region, S(f, p) is the center itself. When the center is outside the region, which can happen when only part of the pixel is inside, the pair is the nearest one on the region. The nearest pair can be found by searching the samples or by any numeric method. The pixel decides which pair is computed, so every pixel gets exactly one pair. A tie goes to the smaller p, and then to the smaller f. For a path-only region, f and p are NaN.
6. **Compare with the mask.** For each stamp region, collect the pixels that are inside it, and collect the pixels that are inside any mask region. The pixels of the stamp region that are also inside a mask region are the shared pixels, and the other pixels of the stamp region are the pixels that are not shared.
7. **Choose a group.** With no mask, use all the pixels inside the stamp region. With invert false, use the pixels that are not shared. With invert true, use the shared pixels.
8. **Apply.** For every pixel in the chosen group, call the operation once with the f and p from step 5, the current color of the pixel and the id of the region. Store the returned color in the pixel before the next call.

Notes on this approach.

- The operation is called once for each pixel, so the result does not depend on how finely a region is sampled, as long as the nearest sample is close to the pixel center.
- A pixel that is inside two stamp regions is visited once for each region, in the order the regions are listed.
- Pixel coordinates appear only in this section. The same plane can be applied to another kind of destination by replacing the pixel grid with the elements of that destination.

## Worked example

This example draws a ring with dark edges and a square notch, and it matches the layout in the input structure section.

1. **Canvas.** The pixel size is 500 by 500 and the cartesian size is 100 by 100, so each pixel is 0.2 cartesian units wide and the origin is at the center.
2. **Path.** A closed circle of radius 40 that starts at (40, 0) and runs counterclockwise. Its length Lp is about 251.3.
3. **Profile.** A straight line from (0, 0) to (0, 10) in profile space, so Lf is 10.
4. **Sweep.** With no initial frame given, the tangent frame is used, and the path velocity at p equal to 0 points along the positive y axis, so T(0) is (0, 1) and N(0) is (-1, 0). The frame turns with the path, so N always points toward the center. Every S(f, p) lies at radius 40 minus f, so the region is the ring between radius 30 and radius 40. In this ring f is the distance in from the outer edge and p is the distance around the ring.
5. **Operation.** Return a dark color when f is below 1 or above 9, and a warm color otherwise. This draws a ring with dark edges. The id argument is not used here.
6. **Mask.** Add one path-only region, a closed square from (35, -5) to (45, 5), with invert set to false. The operation reaches the ring without the square, so the ring has a square notch at its right side. Its f and p values elsewhere are unchanged.
7. **Shape.** Put the stamp in a shape with an identity transform and put the shape in the shape array.

With invert set to true, only the part of the ring that lies under the square would be drawn.

## Glossary

| Term | Definition |
| --- | --- |
| Canvas | A destination for stamp operations, with a pixel size and a cartesian size and its origin at the center |
| Common space | The single cartesian space that all shapes, regions and masks are placed in |
| Polycurve | An ordered list of connected curve segments, open or closed |
| Path | A polycurve that a profile moves along |
| Profile | An open polycurve, written in the sweep frame, that is placed along a path |
| Sweep | The act of moving a profile along a path to cover an area |
| Region | An area made by a sweep, or the inside of a closed path, with its own transform inside its shape |
| Transform | A 3 by 3 matrix, written as an array of nine numbers in column-major order, that places a region inside its shape, or a shape in the common space |
| f | Distance along the profile |
| p | Distance along the path |
| c | The color at the current point, as an array of four numbers |
| id | The id of the region that the current point belongs to |
| Operation | A function that takes f, p, c and id and returns the next color at that point |
| Stamp | An operation applied to one or more regions, with an optional mask |
| Mask | A set of regions, with an invert flag, that cuts the regions of a stamp |
| Shape | A group of stamps with an id and one transform |
| Deferred value | A property given as a function that is called when its value is needed |
| Renderer | The part that applies stamps to a destination such as a canvas |

## Decisions and assumptions

Each row is a point that could not be settled from the description alone. The right column is the decision or assumption that this document uses, and the library's author has confirmed each of them.

| # | Point | Decision |
| --- | --- | --- |
| 1 | Parameters of each segment type | Line has a start point and an end point. Vector has a displacement. Cubic Bezier has a start point, two control points and an end point. Cubic Hermite has a start point, an end point, a start tangent and an end tangent. Arc has a center, a radius, a start angle and a signed sweep angle. A segment after the first is translated so that its first point meets the end of the previous segment |
| 2 | Initial frame | Its origin is the start of the path, so only its axes are given. The side of its y axis, left or right of the tangent, is the only thing that matters |
| 3 | Which f and p a pixel gets | The pixel decides. The pair whose point is nearest to the pixel center is computed, so each pixel gets exactly one pair |
| 4 | When a pixel is inside a region | When at least half of the pixel area is inside the region |
| 5 | Pixel grid layout | The default canvas layout, with the origin at the top left corner, x increasing to the right and y increasing downward. The cartesian space is centered on the canvas with y increasing upward |
| 6 | Color | Four numbers from 0 to 1, and the default pixel is 1, 1, 1, 0 |
| 7 | Transforms | A 3 by 3 matrix written as an array of nine numbers in column-major order, like the transform of HTML. Helpers are provided to build and combine matrices |
| 8 | Regions reused from another shape | A reused region is a copy or a returned value, so it belongs to the shape that holds the stamp and is placed with the transform of that shape |
| 9 | Region reuse | By copying the region when the object is built, or through a deferred value |
| 10 | Deferred values | A callable object that is called when the value is needed. Nothing is cached |
| 11 | Region ids | The id string on the region, or its index in the stamp's region list. Id strings need not be unique, but unique ids are recommended |
| 12 | Invalid input | The library throws an error with a clear message |
| 13 | Destinations | Only the canvas for now |
| 14 | Names in the input structure | Working names that can change |
