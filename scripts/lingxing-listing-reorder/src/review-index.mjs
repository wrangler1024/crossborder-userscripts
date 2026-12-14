// All checks are domain separated and bound to the complete in-account Listing identity.
export async function proofKey(scope,kind,...parts) {
  const bytes=new TextEncoder().encode(JSON.stringify(['listing-reorder-v1',scope,kind,...parts]));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
export const targetKey=(scope,x)=>proofKey(scope,'target',x.target,x.sku,x.msku,x.fnsku);
export const documentKey=(scope,target,x)=>proofKey(scope,'dispatch',target,x.shipment,x.batch,x.po,x.quantity,
  x.former?[x.former]:[x.origin,x.plan,[...x.lineIds].sort()]);
