// Pour régénérer convert.js : npm i mediabunny@1.66.5 esbuild, puis
// npx esbuild outils/convert-src.js --bundle --minify --format=iife --target=safari16.4 --outfile=convert.js (garder l'en-tête de licence)
// Conversion directe d'une vidéo (WebCodecs), sans la rejouer. Utilisée par index.html ; repli : MediaRecorder.
import { Input, Output, Conversion, ConversionCanceledError, BlobSource, BufferTarget, Mp4OutputFormat, Quality, MP4, QTFF, WEBM, MATROSKA, canEncodeVideo } from 'mediabunny';
const err = (code, why) => Object.assign(new Error(why || code), { code, why });
const WCSConvert = async (blob, q, onProg, ctl) => {
  if (!window.VideoDecoder || !window.VideoEncoder) throw err('nofast', 'WebCodecs absent');
  const list = WCSConvert.codec ? [WCSConvert.codec] : q.hevc ? ['hevc', 'avc'] : ['avc'];   // HEVC : même image, moins de place
  for (const [k, codec] of list.entries()) {
    try { return await run(blob, q, onProg, ctl, codec); }
    catch (e) { if (e.code !== 'nofast' || k === list.length - 1) throw e; if (q.note) q.note(codec + ' impossible : ' + e.why); }
  }
};
const run = async (blob, q, onProg, ctl, codec) => {
  const input = new Input({ source: new BlobSource(blob), formats: [MP4, QTFF, WEBM, MATROSKA] });
  let conv = null, stopped = null, tick = Date.now(), dog = 0;
  const halt = e => { if (stopped) return; stopped = e; if (conv) conv.cancel().catch(() => { }); };
  const onVis = () => { if (document.hidden) halt(err('hidden')); };
  ctl.stop = () => halt(err('cancel')); document.addEventListener('visibilitychange', onVis);
  try {
    const v = await input.getPrimaryVideoTrack(), au = await input.getPrimaryAudioTrack(); if (!v) throw err('nofast', 'piste vidéo absente');
    if (!await v.canDecode()) throw err('nofast', 'format non décodable');
    const dur = await input.computeDuration(), W = await v.getDisplayWidth(), H = await v.getDisplayHeight(), k = Math.min(1, q.long / Math.max(W, H)), ev = n => Math.max(2, Math.round(n * k / 2) * 2);
    const width = ev(W), height = ev(H);
    // débit total visé, son compris : le son est recopié tel quel, l'image prend le reste
    const sound = q.total && au ? (await au.computePacketStats(200)).averageBitrate || 0 : 0, bitrate = Math.round(q.total ? Math.max(q.total * 0.55, q.total - sound) : q.max);
    if (!await canEncodeVideo(codec, { width, height, bitrate })) throw err('nofast', 'encodeur absent');
    const fps = (await v.computePacketStats(120)).averagePacketRate, output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    conv = await Conversion.init({ input, output, tracks: 'primary', showWarnings: false,
      video: { width, height, fit: 'fill', codec, quality: new Quality({ bitrate }), keyFrameInterval: q.total ? 4 : 2, allowTransformationMetadata: false, ...(fps > 33 ? { frameRate: 30 } : {}) } });
    if (!conv.isValid) throw err('nofast', 'conversion impossible');
    if (conv.discardedTracks.some(d => d.track === v || d.track === au)) throw err('nofast', 'piste écartée : ' + conv.discardedTracks.map(d => d.reason).join(', '));   // jamais de vidéo sans son
    if (stopped) throw stopped;
    conv.onProgress = p => { tick = Date.now(); onProg(p * dur, dur); };
    dog = setInterval(() => { if (Date.now() - tick > 20000) halt(err('nofast', 'conversion figée')); }, 1000); tick = Date.now();
    await conv.execute(); if (stopped) throw stopped;
    return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), type: 'video/mp4', capped: false, secs: dur, dur, codec };
  } catch (e) { throw stopped || (e && e.code ? e : e instanceof ConversionCanceledError ? err('cancel') : err('nofast', (e && (e.name + ' ' + e.message) || '').slice(0, 160))); }
  finally { clearInterval(dog); document.removeEventListener('visibilitychange', onVis); ctl.stop = null; try { input.dispose(); } catch (e) { } }
};
window.WCSConvert = WCSConvert;
