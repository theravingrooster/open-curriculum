## Thesis

Gauss’s theorem relates the flux of a vector field through a closed surface to the volume integral of its divergence. Stokes’s theorem relates circulation around a loop to the flux of curl through the spanning surface.

## The main ideas

- ∫_S F·dA = ∫_V (∇·F) dV connects boundary flux to interior sources for any smooth F and closed S.
- ∮_C F·dl = ∫_Σ (∇×F)·dA connects loop circulation to curl through any surface Σ bounded by C.
- The theorems justify converting differential Maxwell equations to integral forms used in symmetric problems.
- Choosing convenient Gaussian or Amperian surfaces is an application of the Gauss’s-law pattern.
- Irrotational fields, with curl zero, allow a single-valued potential when the domain is simply connected.

## Vector integral calculus

Cut a volume into small cells and add the outward flux through every face. Interior faces cancel in pairs, because the flux leaving one cell enters the next. What survives is the flux through the outer surface, and in the small-cell limit that leftover is the volume integral of the divergence. The same cancellation on a tiled surface leaves circulation around the rim equal to the flux of curl through the surface.

Divergence and curl are precisely the volume and area limits that survive that cancellation. Faraday’s law in integral form and Ampère’s law with displacement current follow at once from the differential statements.

The electric field of a point charge is the working example. Spherical symmetry makes the flux integral trivial, and Gauss’s theorem then recovers the inverse-square field. The theorems assume smooth fields. A single-valued potential also needs a simply connected region. Those conditions fail once currents thread a loop or charges sit on surfaces.

A symmetric Gauss or Ampère surface reduces a field calculation to one flux or circulation integral. Without that symmetry the integral form still holds, yet it no longer solves for the field by itself.

## Official text

Read the full chapter at [Volume II, Chapter 3: Vector integral calculus](https://www.feynmanlectures.caltech.edu/II_03.html).

## Related

- [[feynman-ii-02]] — divergence and curl defined before the integral theorems.
- [[feynman-ii-05]] — Gauss’s law applied to electrostatic charge distributions.
