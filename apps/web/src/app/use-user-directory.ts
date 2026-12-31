import { useEffect, useState } from "react";

import { loadUserDirectory, type UserDirectory } from "./user-directory.js";

const emptyDirectory: UserDirectory = new Map();

/** Loads display names for member IDs. Unknown members keep a neutral label. */
export function useUserDirectory(
  userIds: ReadonlyArray<string | null | undefined>,
): UserDirectory {
  const [directory, setDirectory] = useState(emptyDirectory);
  const key = [...new Set(userIds)].filter(Boolean).sort().join(",");

  useEffect(() => {
    let active = true;
    if (!key) {
      setDirectory(emptyDirectory);
      return undefined;
    }
    void loadUserDirectory(key.split(",")).then(
      (next) => {
        if (active) setDirectory(next);
      },
      () => {
        if (active) setDirectory(emptyDirectory);
      },
    );
    return () => {
      active = false;
    };
  }, [key]);

  return directory;
}
