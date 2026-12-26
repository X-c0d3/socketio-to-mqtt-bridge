// Resolves with undefined if the promise takes longer than ms. The promise itself keeps running.
export const waitAtMost = <T>(promise: Promise<T>, ms: number): Promise<T | undefined> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    promise.then(resolve, reject).then(() => clearTimeout(timer));
  });
