// Each bar measures a short slice of the same PCM block sent to the live relay.
export function microphoneEnvelope(samples: Float32Array): number[] {
  const bars = 32;
  return Array.from({ length: bars }, (_, index) => {
    const start = Math.floor(index * samples.length / bars);
    const end = Math.floor((index + 1) * samples.length / bars);
    let energy = 0;
    for (let i = start; i < end; i++) energy += samples[i]! ** 2;
    const rms = Math.sqrt(energy / Math.max(1, end - start));
    return Math.min(1, Math.max(0, (rms - 0.004) * 8));
  });
}
