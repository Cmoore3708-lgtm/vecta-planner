import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import sharp from 'sharp';
import {confirmationContent,confirmationPreviewHtml} from '../../lib/portal-email.js';

test('the booking email plate stays slim and its tyre rate is specific on desktop and iPhone', {
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:40000
},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const job={registration:'WM74EJG',vehicle:'ALFA ROMEO GIULIA VELOCE TB AUTO',booking_date:'2027-01-07',
  job_type:'Tyres',work_required:'Tyre quantity: 2\nPrice to be confirmed.\n\nQuoted as £205 a corner.',amount_quoted:0};
 const image=await sharp({create:{width:500,height:220,channels:4,background:{r:170,g:12,b:26,alpha:0.85}}}).png().toBuffer();
 const content=confirmationContent(job,'https://portal.example.invalid/track',image.toString('base64'));
 try{
  for(const [device,frameWidth] of [['Desktop Chrome',560],['iPhone 13',320],['iPhone SE',285]]){
   const context=await browser.newContext(devices[device]);await context.route('**/*',route=>route.abort());
   const page=await context.newPage();
   await page.setContent('<iframe style="border:0;width:'+frameWidth+'px;height:1300px"></iframe>');
   const frame=await page.locator('iframe').elementHandle().then(el=>el.contentFrame());
   await frame.setContent(confirmationPreviewHtml(content));
   const plate=frame.locator('[data-booking-registration-plate]');
   const geometry=await plate.evaluate(el=>{
    const b=el.getBoundingClientRect(),country=el.querySelector('[data-confirmation-field=country]'),r=document.createRange();
    r.selectNodeContents(country);
    return {width:b.width,height:b.height,ratio:b.width/b.height,gbLines:r.getClientRects().length,viewport:innerWidth,right:b.right};
   });
   assert.ok(geometry.width<=128&&geometry.height<=32&&geometry.ratio>=3.5&&geometry.right<=geometry.viewport,JSON.stringify({device,geometry}));
   assert.equal(geometry.gbLines,1,device);
   await frame.locator('[data-vecta-garage-email]').getByText('Earn 2.5% back on this tyre booking.').waitFor();
   assert.doesNotMatch(await frame.locator('[data-vecta-garage-email]').textContent(),/£15\.50|£10\.25|up to 5%/i);
   await context.close();
  }
 }finally{await browser.close();}
});
