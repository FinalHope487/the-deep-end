// A dev server that nobody uses closes by itself. Shared by tools/serve.mjs and workbench/serve.mjs.
//   --idle=<minutes>  default 30; 0: never (only while someone watches it)
// In use means: a request came in. A page that has loaded asks for nothing more, so every page is sent with ALIVE, which reports
// once a minute while somebody presses, clicks or touches. A tab that is only left open does not keep the server up.
export const ALIVE = "<script>{let used=false;for(const e of ['keydown','pointerdown','pointermove','touchstart','touchmove','wheel'])addEventListener(e,()=>{used=true},{passive:true,capture:true});setInterval(()=>{if(used){used=false;fetch('/alive').catch(()=>{})}},60000)}</script>";

export function closeWhenIdle(args = process.argv.slice(2)) {
  const given = args.find((a) => a.startsWith('--idle=')), minutes = given ? Number(given.slice(7)) : 30;
  if (!(minutes >= 0)) throw new Error('--idle=<minutes>: a number, 0 for never');
  let last = Date.now();
  if (minutes > 0) {
    setInterval(() => {
      if (Date.now() - last < minutes * 60000) return;
      console.log(`nobody used it for ${minutes} min: closed`);
      process.exit(0);
    }, Math.min(15000, minutes * 15000)).unref();
  }
  // to be called with every request; true: it was only the report of a page in use, and is answered
  return (req, res) => {
    last = Date.now();
    if (req.url !== '/alive') return false;
    res.writeHead(204); res.end();
    return true;
  };
}
