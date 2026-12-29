import {catalog} from './channels.js';
import {fail,site} from './accounts.js';
const formats={name:/^[\p{L} ]{1,255}$/u,last_name:/^[\p{L} ]{1,100}$/u,phone:/^628\d{7,12}$/,
  postcode:/^\d{5}$/,address:/^[^\p{C}]{3,255}$/u,city:/^[\p{L} .-]{2,80}$/u,state:/^[\p{L} .-]{2,80}$/u};
export function buyerPayload(env,user,method,buyer={},amount){
  const c=catalog.get(method),customer={email:user.email};
  if(!buyer||typeof buyer!=='object'||Array.isArray(buyer)||Object.keys(buyer).some(k=>!c.fields.includes(k)))fail(400,'invalid_buyer');
  for(const k of c.fields){
    const value=buyer[k];
    if(typeof value!=='string'||!value.trim()||!formats[k].test(value.trim()))fail(400,'invalid_buyer');
    customer[k]=value.trim();
  }
  if(['DIRECT_DEBIT_BRI','PEER_TO_PEER_AKULAKU'].includes(method))customer.id=user.id;
  const data={customer};
  if(c.lineItems){
    const item={name:'Kembar 365',price:amount,quantity:1};
    if(c.category==='paylater')Object.assign(item,{id:'kembar365',sku:'KEMBAR365',category:'Software'});
    if(['PEER_TO_PEER_KREDIVO','PEER_TO_PEER_INDODANA'].includes(method)){
      const {name,last_name,phone,address,city,postcode}=customer;
      data.shipping_address={first_name:name,phone,address,city,postal_code:postcode,country_code:'ID'};
      item.type='digital';
      if(last_name){
        if(!env.DOKU_PRODUCT_IMAGE||!env.DOKU_PRODUCT_CATEGORY)fail(503,'checkout_disabled');
        data.billing_address={...data.shipping_address,last_name};delete customer.last_name;
        item.image_url=env.DOKU_PRODUCT_IMAGE;item.category=env.DOKU_PRODUCT_CATEGORY;
      }else item.url=site(env)+'/pricing/';
    }
    data.line_items=[item];
  }
  return data;
}
