function toDecimalParts(value) {
  if (!Number.isFinite(value)) {
    throw new TypeError("Quantity values must be finite numbers.");
  }

  const normalized = Object.is(value, -0)
    ? "0"
    : value.toString().toLowerCase();
  const [coefficient, exponentPart = "0"] = normalized.split("e");
  const exponent = Number(exponentPart);
  const negative = coefficient.startsWith("-");
  const unsignedCoefficient = coefficient.replace(/^[+-]/, "");
  const [whole, fraction = ""] = unsignedCoefficient.split(".");
  let digits = `${whole}${fraction}`.replace(/^0+(?=\d)/, "");
  let scale = fraction.length - exponent;

  if (scale < 0) {
    digits += "0".repeat(-scale);
    scale = 0;
  }

  const magnitude = BigInt(digits || "0");
  return { units: negative ? -magnitude : magnitude, scale };
}

function scaledUnits(parts, scale) {
  return parts.units * 10n ** BigInt(scale - parts.scale);
}

function compareQuantities(left, right) {
  const scale = Math.max(left.scale, right.scale);
  const leftUnits = scaledUnits(left, scale);
  const rightUnits = scaledUnits(right, scale);

  return leftUnits < rightUnits ? -1 : leftUnits > rightUnits ? 1 : 0;
}

function fromDecimalParts(units, scale) {
  if (units === 0n) return 0;

  const negative = units < 0n;
  let digits = (negative ? -units : units).toString();
  if (scale === 0) return Number(`${negative ? "-" : ""}${digits}`);

  digits = digits.padStart(scale + 1, "0");
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  const decimal = fraction ? `${whole}.${fraction}` : whole;

  return Number(`${negative ? "-" : ""}${decimal}`);
}

export function addQuantities(left, right) {
  const leftParts = toDecimalParts(left);
  const rightParts = toDecimalParts(right);
  const scale = Math.max(leftParts.scale, rightParts.scale);

  return fromDecimalParts(
    scaledUnits(leftParts, scale) + scaledUnits(rightParts, scale),
    scale,
  );
}

export function subtractQuantities(left, right) {
  const leftParts = toDecimalParts(left);
  const rightParts = toDecimalParts(right);
  const scale = Math.max(leftParts.scale, rightParts.scale);

  return fromDecimalParts(
    scaledUnits(leftParts, scale) - scaledUnits(rightParts, scale),
    scale,
  );
}

export function quantitySumExceeds(left, right, maximum) {
  const leftParts = toDecimalParts(left);
  const rightParts = toDecimalParts(right);
  const maximumParts = toDecimalParts(maximum);
  const scale = Math.max(leftParts.scale, rightParts.scale, maximumParts.scale);
  const totalUnits =
    scaledUnits(leftParts, scale) + scaledUnits(rightParts, scale);

  return totalUnits > scaledUnits(maximumParts, scale);
}

export function quantityIsLessThan(left, right) {
  return compareQuantities(toDecimalParts(left), toDecimalParts(right)) < 0;
}
