/** 按句号或标点切分文案为字幕段。 */
export function splitScriptToCaptions(text: string, mode: 'period' | 'punctuation'): string[] {
  const t = text.trim();
  if (!t) return [];
  if (mode === 'punctuation') {
    const parts: string[] = [];
    let buf = '';
    for (const ch of t) {
      if ('，。！；？：'.includes(ch)) {
        if ('？！'.includes(ch)) parts.push((buf + ch).trim());
        else if (buf.trim()) parts.push(buf.trim());
        buf = '';
      } else buf += ch;
    }
    if (buf.trim()) parts.push(buf.trim());
    return parts.filter(Boolean);
  }
  const parts = t.split(/[。！？.!?]/).map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts : [t];
}

/** 客户端探测音频文件真实时长（秒）。失败返回 0。 */
export function detectAudioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    const cleanup = () => URL.revokeObjectURL(url);
    audio.onloadedmetadata = () => {
      const d = audio.duration;
      cleanup();
      resolve(Number.isFinite(d) && d > 0 ? d : 0);
    };
    audio.onerror = () => { cleanup(); resolve(0); };
    audio.src = url;
  });
}
