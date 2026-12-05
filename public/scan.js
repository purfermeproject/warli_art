// Camera QR scanning for the offline-sale screen, where the browser supports BarcodeDetector.
// Falls back silently to typing / pasting the artwork ID or verify URL.
(function () {
  const btn = document.getElementById('scan');
  const video = document.getElementById('cam');
  const input = document.getElementById('artwork');
  if (!btn || !('BarcodeDetector' in window) || !navigator.mediaDevices) return;
  btn.hidden = false;
  btn.addEventListener('click', async () => {
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = stream; video.style.display = 'block'; await video.play();
    const tick = async () => {
      const codes = await detector.detect(video).catch(() => []);
      const hit = codes.map((c) => (c.rawValue.match(/WAR-\d{4}-\d{5}/) || [])[0]).find(Boolean);
      if (hit) { stream.getTracks().forEach((t) => t.stop()); input.value = hit; document.getElementById('find').submit(); return; }
      requestAnimationFrame(tick);
    };
    tick();
  });
})();
