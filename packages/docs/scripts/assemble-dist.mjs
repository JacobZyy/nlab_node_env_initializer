import { assembleDist } from "./release-lib.mjs";

const result = await assembleDist();
console.log(
  `assembled ${result.dist}: version ${result.version}; platforms ${result.artifacts
    .map((artifact) => artifact.platform)
    .join(", ")}`,
);
