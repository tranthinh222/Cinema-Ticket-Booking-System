import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api-client";

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 5 * 60_000,
        retry: (failureCount, error) => {
          if (error?.name === "AbortError") return false;
          if (error instanceof ApiError && error.status < 500)
            return false;
          return failureCount < 1;
        },
      },
      // Never repeat a booking or payment mutation automatically.
      mutations: { retry: false },
    },
  });
}

export const queryClient = createQueryClient();
