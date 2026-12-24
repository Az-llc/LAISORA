export function coalesced(run: () => Promise<void>): () => void {
  let running = false;
  let again = false;
  const start = async (): Promise<void> => {
    running = true;
    try {
      do {
        again = false;
        await run();
      } while (again);
    } finally { running = false; }
  };
  return () => {
    if (running) again = true;
    else void start();
  };
}
