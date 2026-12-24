'use strict';
// Lecteur YouTube isolé dans sa propre page : il marche à l'identique dans l'onglet et dans la mini-fenêtre.
window.start = (o, cb) => {
  window.onYouTubeIframeAPIReady = () => new YT.Player('yt', {
    width: '100%', height: '100%', videoId: o.id,
    playerVars: { autoplay: o.play ? 1 : 0, start: Math.floor(o.at) || 0, playsinline: 1, rel: 0, origin: location.origin },
    events: { onReady: e => cb.ready(e.target), onStateChange: e => cb.state(e.data), onError: e => cb.error(e.data) },
  });
  document.head.append(Object.assign(document.createElement('script'), { src: 'https://www.youtube.com/iframe_api', onerror: () => cb.fail() }));
};
