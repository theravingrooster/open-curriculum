## Thesis

Gauss’s theorem relates the flux of a vector field through a closed surface to the volume integral of its divergence; Stokes’s theorem relates circulation around a loop to the flux of curl through the spanning surface.

## The main ideas

- ∫_S F·dA = ∫_V (∇·F) dV connects boundary flux to interior sources for any smooth F and closed S.
- ∮_C F·dl = ∫_Σ (∇×F)·dA connects loop circulation to curl through any surface Σ bounded by C.
- The theorems justify converting differential Maxwell equations to integral forms used in symmetric problems.
- Choosing convenient Gaussian or Amperian surfaces is an application of Gauss’s law pattern.
- Irrotational fields (curl zero) allow a single-valued potential when the domain is simply connected.

## Vector integral calculus

Feynman derives the integral theorems by subdividing volume or area into small cells and summing cancellations on interior faces. He works examples such as the electric field of a point charge, where spherical symmetry makes the flux integral trivial.

The mechanism is that divergence and curl are precisely the volume and area limits that survive when interior contributions cancel in the sum. Faraday’s law in integral form and Ampère’s law with displacement current follow directly.

He warns that the theorems assume smooth fields and simply connected regions when asserting a single-valued potential, conditions that matter once currents thread a loop or charges sit on surfaces.

Implication: compute fields with high symmetry by picking surfaces or loops where F is constant or parallel to dA or dl, then equate to volume or area integrals of ∇·F or ∇×F.

## Official text

Read the full chapter at [Volume II, Chapter 3: Vector integral calculus](https://www.feynmanlectures.caltech.edu/II_03.html).

## Related

- [[feynman-ii-02]] — divergence and curl defined before the integral theorems.
- [[feynman-ii-05]] — Gauss’s law applied to electrostatic charge distributions.