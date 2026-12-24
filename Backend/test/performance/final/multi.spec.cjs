const assert=require('node:assert/strict')
const {validate}=require('./multi.cjs')
const t={name:'multi-shop-009',paths:{5:'/reviews/product/p-uuid'}}
assert(validate('[{"name":"multi-shop-009-item-3"}]',8,t))
assert(!validate('[{"name":"multi-shop-009-item-3"},{"slug":"multi-shop-010"}]',7,t))
assert(!validate('[]',2,t))
assert(validate('[{"productId":"p-uuid"}]',5,t))
assert(!validate('[{"productId":"other"}]',5,t))
