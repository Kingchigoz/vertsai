# Vertsai website brand assets

Copy this folder into your Next.js project at:

    /public/brand/

Use:
- `/brand/vertsai-logo-horizontal-dark.svg` — website header/navbar
- `/brand/vertsai-wordmark-dark.svg` — wordmark on dark backgrounds
- `/brand/vertsai-wordmark-light.svg` — wordmark on light backgrounds
- `/brand/vertsai-symbol.svg` — standalone V mark
- `/brand/vertsai-logo-primary-dark.svg` — stacked marketing logo
- `/brand/favicon.svg` — browser favicon
- `vertsai-brand.css` — brand color tokens

Example in Next.js:

    <Image
      src="/brand/vertsai-logo-horizontal-dark.svg"
      alt="Vertsai"
      width={230}
      height={48}
      priority
    />

These are actual SVG files made from vector paths/shapes, not PNG images renamed
or embedded inside SVG files. They are a clean reconstruction of the approved
visual concept, not the inaccessible original source/vector artwork from the
image-generation model.
