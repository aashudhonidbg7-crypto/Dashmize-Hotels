/* Product showcase: all numbers and screens are illustrative preview data,
   separate from the hotel database and login process. */
(() => {
  const stage = document.querySelector('#dmLaptopPreview .dm-laptop-stage');
  if (!stage) return;
  const screen = stage.querySelector('.dm-laptop-screen');
  const layers = Array.from(screen.querySelectorAll('img'));
  const metric = stage.querySelector('.dm-laptop-metric');
  const caption = metric.querySelector('.dm-metric-caption');
  const number = metric.querySelector('.dm-metric-number');
  const icon = metric.querySelector('.dm-metric-icon i');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const screens = {"dashboard":"assets/img/showcase-dashboard.webp","rooms":"assets/img/showcase-rooms.webp","bookings":"assets/img/showcase-bookings.webp","billing":"assets/img/showcase-billing.webp","expenses":"assets/img/showcase-expenses.webp"};
  const items = [
    {page:'rooms',     label:'Available rooms',     value:'18',        icon:'bi-door-open'},
    {page:'dashboard', label:"Today's revenue",     value:'₹1,24,680', icon:'bi-currency-rupee'},
    {page:'bookings',  label:'New bookings',         value:'24',        icon:'bi-calendar-check'},
    {page:'dashboard', label:'Occupancy rate',       value:'82%',       icon:'bi-bar-chart-line'},
    {page:'dashboard', label:'Pending checkouts',    value:'17',        icon:'bi-box-arrow-right'},
    {page:'billing',   label:'Payments received',    value:'₹2,96,450', icon:'bi-wallet2'},
    {page:'expenses',  label:'Pending approvals',    value:'₹18,150',   icon:'bi-receipt'}
  ];
  // Corners of the actual display in the source artwork (1536 × 1024).
  // Compute a perspective transform from a rectangle to its four corners.
  const corners = [[196,208],[1021,241],[1070,727],[230,762]]
    .map(([x,y]) => [x/1536,y/1024]);
  function fitScreen() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]] = corners;
    const dx1=x1-x2, dx2=x3-x2, dx3=x0-x1+x2-x3;
    const dy1=y1-y2, dy2=y3-y2, dy3=y0-y1+y2-y3;
    const den=dx1*dy2-dx2*dy1;
    const g=(dx3*dy2-dx2*dy3)/den;
    const k=(dx1*dy3-dx3*dy1)/den;
    const a=x1-x0+g*x1, b=x3-x0+k*x3;
    const d=y1-y0+g*y1, e=y3-y0+k*y3;
    const matrix=[a,d*h/w,0,g/w, b*w/h,e,0,k/h, 0,0,1,0, x0*w,y0*h,0,1];
    screen.style.transform='matrix3d('+matrix.join(',')+')';
    screen.style.visibility='visible';
  }
  let index=0, visible=0, timer=null, transition=null, busy=false;
  function updateMetric(item) {
    caption.textContent=item.label;
    number.textContent=item.value;
    icon.className='bi '+item.icon;
  }
  function reset() {
    clearTimeout(transition); busy=false;
    layers[0].src=screens[items[index].page];
    layers[0].style.opacity='1';
    layers[1].style.opacity='0';
    metric.classList.remove('is-changing');
    updateMetric(items[index]);
    visible=0;
  }
  function next() {
    if (motion.matches || document.hidden || !stage.clientWidth || busy) return;
    busy=true;
    index=(index+1)%items.length;
    const item=items[index];
    const target=1-visible;
    metric.classList.add('is-changing');
    layers[target].src=screens[item.page];
    transition=setTimeout(() => {
      layers[target].style.opacity='1';
      layers[visible].style.opacity='0';
      updateMetric(item);
      metric.classList.remove('is-changing');
      visible=target;
      busy=false;
    }, 340);
  }
  function start() {
    clearInterval(timer);
    clearTimeout(transition);
    reset();
    if (!motion.matches) timer=setInterval(next,4400);
  }
  if ('ResizeObserver' in window) new ResizeObserver(fitScreen).observe(stage);
  window.addEventListener('resize',fitScreen,{passive:true});
  motion.addEventListener?.('change',start);
  fitScreen();
  start();
})();
