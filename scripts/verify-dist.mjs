import { verifyDist } from "./release-lib.mjs";

const result = await verifyDist();
console.log(
  `verified dist: version ${result.version}; platforms ${result.artifacts
    .map((artifact) => artifact.platform)
    .join(", ")}`,
);
