## Thesis

Rotation in a plane is most naturally represented by complex multiplication: multiplying a position x + iy by e^(iθ) rotates it through θ without changing its magnitude.

## The main ideas

- A vector (x, y) can be written as the complex number z = x + iy.
- The rotation formulas x′ = x cos θ − y sin θ, y′ = x sin θ + y cos θ are equivalent to z′ = z e^(iθ).
- Euler's relation e^(iθ) = cos θ + i sin θ packages sine and cosine into one exponential.
- Differentiating e^(iωt) turns rotation into multiplication by iω, which is how oscillations link to imaginary rates.
- Three-dimensional rotations require quaternions or matrices; the two-dimensional case is the template.

## Rotation in two dimensions

Feynman uses the draining dish on a turntable as a physical rotation and then asks for the algebraic rule that produces the same transformation. Writing z = x + iy, he shows that a fixed-length rotation must be a multiplication by a complex number of unit magnitude. Identifying that number with cos θ + i sin θ gives the standard rotation matrix in one step.

He points ahead to oscillators and waves: a displacement described by e^(iωt) rotates in the complex plane at frequency ω, and taking real or imaginary parts recovers cosine or sine motion. The chapter is partly mathematical scaffolding, but the mechanism is geometric: complex multiplication is rotation plus scaling.

Implication: any harmonic motion or phasor analysis in later chapters rests on treating e^(iθ) as a rotation operator, not merely a notational trick.

## Official text

Read the full chapter at [Volume I, Chapter 18: Rotation in two dimensions](https://www.feynmanlectures.caltech.edu/I_18.html).

## Related

- [[feynman-i-17]] — space-time, another context where linear transformations preserve an invariant.
- [[feynman-i-22]] — full development of complex numbers for oscillations.