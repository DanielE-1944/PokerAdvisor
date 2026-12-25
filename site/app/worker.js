importScripts('engine.js');
self.onmessage = function (e) {
  var q = e.data;
  self.postMessage(self.Poker.simulate(q.hero, q.board, q.opps, q.range, 200000, 1500));
};
