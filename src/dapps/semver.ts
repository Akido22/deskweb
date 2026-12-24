/** SemVer 2.0.0 precedence without numeric overflow or dependencies. */
import { DappPackageError, isValidDappVersion } from "./manifest";

function compareNumeric(left: string, right: string): number {
  if (left.length !== right.length) {
    return left.length < right.length ? -1 : 1;
  }
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/** Compare two strict SemVer strings; build metadata does not affect order. */
export function compareDappVersions(left: string, right: string): -1 | 0 | 1 {
  if (!isValidDappVersion(left) || !isValidDappVersion(right)) {
    throw new DappPackageError(
      "invalid-version",
      `cannot compare invalid versions "${left}" and "${right}"`,
    );
  }
  const leftNoBuild = left.split("+", 1)[0] ?? left;
  const rightNoBuild = right.split("+", 1)[0] ?? right;
  const leftDash = leftNoBuild.indexOf("-");
  const rightDash = rightNoBuild.indexOf("-");
  const leftCore = (
    leftDash < 0 ? leftNoBuild : leftNoBuild.slice(0, leftDash)
  ).split(".");
  const rightCore = (
    rightDash < 0 ? rightNoBuild : rightNoBuild.slice(0, rightDash)
  ).split(".");
  for (let index = 0; index < 3; index += 1) {
    const compared = compareNumeric(
      leftCore[index] ?? "0",
      rightCore[index] ?? "0",
    );
    if (compared !== 0) {
      return compared < 0 ? -1 : 1;
    }
  }

  const leftPre =
    leftDash < 0 ? [] : leftNoBuild.slice(leftDash + 1).split(".");
  const rightPre =
    rightDash < 0 ? [] : rightNoBuild.slice(rightDash + 1).split(".");
  if (leftPre.length === 0 || rightPre.length === 0) {
    if (leftPre.length === rightPre.length) {
      return 0;
    }
    return leftPre.length === 0 ? 1 : -1;
  }
  const shared = Math.min(leftPre.length, rightPre.length);
  for (let index = 0; index < shared; index += 1) {
    const leftPart = leftPre[index] ?? "";
    const rightPart = rightPre[index] ?? "";
    if (leftPart === rightPart) {
      continue;
    }
    const leftNumeric = /^\d+$/.test(leftPart);
    const rightNumeric = /^\d+$/.test(rightPart);
    if (leftNumeric && rightNumeric) {
      return compareNumeric(leftPart, rightPart) < 0 ? -1 : 1;
    }
    if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1;
    }
    return leftPart < rightPart ? -1 : 1;
  }
  if (leftPre.length === rightPre.length) {
    return 0;
  }
  return leftPre.length < rightPre.length ? -1 : 1;
}
