export function fft(re:Float64Array,im:Float64Array){
  const N=re.length;
    for (let i = 1, j = 0; i < N; i++) {
      let b = N >> 1;
      for (; j & b; b >>= 1) j ^= b;
      j ^= b;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let width = 2; width <= N; width *= 2) {
      const step = (-2 * Math.PI) / width;
      for (let k = 0; k < width / 2; k++) {
        const c = Math.cos(k * step),
          s = Math.sin(k * step);
        for (let i = k; i < N; i += width) {
          const j = i + width / 2,
            a = c * re[j] - s * im[j],
            b = s * re[j] + c * im[j];
          re[j] = re[i] - a;
          im[j] = im[i] - b;
          re[i] += a;
          im[i] += b;
        }
      }
    }
}
