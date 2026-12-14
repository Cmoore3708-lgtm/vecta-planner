import { copyFileSync } from 'node:fs';

copyFileSync('website/index.html','dist/vecta-site-index.html');
copyFileSync('website/booking/index.html','dist/vecta-site-booking.html');
copyFileSync('website/directions.html','dist/vecta-site-directions.html');
for (const page of ['privacy', 'terms']) {
  copyFileSync('website/' + page + '.html', 'dist/vecta-site-' + page + '.html');
}
for (const asset of ['vecta-location-map.jpg', 'vecta-location-marker-cleanup.webp', 'your-garage-qashqai.webp', 'your-garage-email-qashqai.png']) {
  copyFileSync('website/assets/' + asset, 'dist/assets/' + asset);
}
