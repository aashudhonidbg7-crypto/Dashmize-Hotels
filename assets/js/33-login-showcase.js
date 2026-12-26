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
    screen.style.transform='none';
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
