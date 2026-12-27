import { configure } from "@testing-library/react";

// Pages are lazy-loaded, and a cold CI runner can need a few seconds to import one,
// so every findBy*/waitFor waits up to 5 s instead of the 1 s default.
configure({ asyncUtilTimeout: 5000 });
