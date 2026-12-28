// What the files of the overlay page share.
export const live = {
  state: null, // the app's state, as sent by the main program
  stream: null, // the reaction being captured
  preview: 0, // how live the app window's pictures have to be: 2 fully, 1 now and then, 0 not at all
  view: 'side', // what the app window shows: 'side', 'cut' or 'screen'
};
export const video = document.querySelector('#v');
export const stats = (window.stats = { frames: 0, cut: 0, ms: 0 }); // read by the tests

// Milliseconds between two pictures for the app window.
export const pace = fast => (live.preview === 2 ? fast : 1000);

export async function encode(canvas, type, quality) {
  const blob = await canvas.convertToBlob({ type, quality });
  return blob.arrayBuffer();
}
