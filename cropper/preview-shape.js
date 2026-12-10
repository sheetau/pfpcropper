const PREVIEW_CORNER_SMOOTHING = 0.6;

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

function formatPathNumber(value) {
  return Number(value.toFixed(4));
}

function getSquircleCornerParams(
  cornerRadius,
  cornerSmoothing,
  roundingAndSmoothingBudget,
) {
  if (!cornerRadius) {
    return {
      a: 0,
      b: 0,
      c: 0,
      d: 0,
      p: 0,
      arcSectionLength: 0,
      cornerRadius: 0,
    };
  }

  const maxCornerSmoothing =
    roundingAndSmoothingBudget / cornerRadius - 1;
  const smoothing = Math.max(
    0,
    Math.min(cornerSmoothing, maxCornerSmoothing),
  );
  const p = Math.min(
    (1 + smoothing) * cornerRadius,
    roundingAndSmoothingBudget,
  );
  const arcMeasure = 90 * (1 - smoothing);
  const arcSectionLength =
    Math.sin(toRadians(arcMeasure / 2)) * cornerRadius * Math.sqrt(2);
  const angleAlpha = (90 - arcMeasure) / 2;
  const p3ToP4Distance =
    cornerRadius * Math.tan(toRadians(angleAlpha / 2));
  const angleBeta = 45 * smoothing;
  const c = p3ToP4Distance * Math.cos(toRadians(angleBeta));
  const d = c * Math.tan(toRadians(angleBeta));
  const b = (p - arcSectionLength - c - d) / 3;

  return {
    a: 2 * b,
    b,
    c,
    d,
    p,
    arcSectionLength,
    cornerRadius,
  };
}

export function getSquirclePath(width, height, radiusPercent, smoothing = PREVIEW_CORNER_SMOOTHING) {
  const roundingBudget = Math.min(width, height) / 2;
  const cornerRadius = Math.min(
    roundingBudget,
    (Math.min(width, height) * radiusPercent) / 100,
  );
  const { a, b, c, d, p, arcSectionLength } = getSquircleCornerParams(
    cornerRadius,
    smoothing,
    roundingBudget,
  );
  const r = formatPathNumber(cornerRadius);
  const values = {
    w: formatPathNumber(width),
    h: formatPathNumber(height),
    a: formatPathNumber(a),
    ab: formatPathNumber(a + b),
    abc: formatPathNumber(a + b + c),
    c: formatPathNumber(c),
    d: formatPathNumber(d),
    p: formatPathNumber(p),
    arc: formatPathNumber(arcSectionLength),
    r,
  };

  // Keep the same segments at zero radius so clip-path can interpolate to a square.
  return [
    `M ${formatPathNumber(width - p)} 0`,
    `c ${values.a} 0 ${values.ab} 0 ${values.abc} ${values.d}`,
    `a ${values.r} ${values.r} 0 0 1 ${values.arc} ${values.arc}`,
    `c ${values.d} ${values.c} ${values.d} ${formatPathNumber(b + c)} ${values.d} ${values.abc}`,
    `L ${values.w} ${formatPathNumber(height - p)}`,
    `c 0 ${values.a} 0 ${values.ab} ${formatPathNumber(-d)} ${values.abc}`,
    `a ${values.r} ${values.r} 0 0 1 ${formatPathNumber(-arcSectionLength)} ${values.arc}`,
    `c ${formatPathNumber(-c)} ${values.d} ${formatPathNumber(-(b + c))} ${values.d} ${formatPathNumber(-(a + b + c))} ${values.d}`,
    `L ${values.p} ${values.h}`,
    `c ${formatPathNumber(-a)} 0 ${formatPathNumber(-(a + b))} 0 ${formatPathNumber(-(a + b + c))} ${formatPathNumber(-d)}`,
    `a ${values.r} ${values.r} 0 0 1 ${formatPathNumber(-arcSectionLength)} ${formatPathNumber(-arcSectionLength)}`,
    `c ${formatPathNumber(-d)} ${formatPathNumber(-c)} ${formatPathNumber(-d)} ${formatPathNumber(-(b + c))} ${formatPathNumber(-d)} ${formatPathNumber(-(a + b + c))}`,
    `L 0 ${values.p}`,
    `c 0 ${formatPathNumber(-a)} 0 ${formatPathNumber(-(a + b))} ${values.d} ${formatPathNumber(-(a + b + c))}`,
    `a ${values.r} ${values.r} 0 0 1 ${values.arc} ${formatPathNumber(-arcSectionLength)}`,
    `c ${values.c} ${formatPathNumber(-d)} ${formatPathNumber(b + c)} ${formatPathNumber(-d)} ${values.abc} ${formatPathNumber(-d)}`,
    "Z",
  ].join(" ");
}
