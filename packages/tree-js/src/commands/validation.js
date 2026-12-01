import catalog from './catalog.json' with { type: 'json' };
import { WorldError } from '../engine/EventSystem.js';
export { catalog };
export const tools = new Map(catalog.tools.map(tool=>[tool.name,tool]));
export function validate(schema,value,path='args') {
  if(schema.$ref) return validate(catalog.$defs[schema.$ref.split('/').pop()],value,path);
  const fail = message => {throw new WorldError('INVALID_ARGUMENT',`${path}: ${message}`);};
  if(schema.enum && !schema.enum.includes(value)) fail('不在允许值中');
  if(schema.type==='object') {
    if(!value||typeof value!=='object'||Array.isArray(value))fail('需要对象');
    for(const key of schema.required||[])if(!(key in value))fail(`缺少 ${key}`);
    for(const [key,child] of Object.entries(value)) {
      if(schema.properties?.[key])validate(schema.properties[key],child,`${path}.${key}`);
      else if(schema.additionalProperties===false)fail(`未知字段 ${key}`);
    }
  }
  if(schema.type==='array') {
    if(!Array.isArray(value))fail('需要数组');
    if(value.length<(schema.minItems??0)||value.length>(schema.maxItems??Infinity))fail('数组长度无效');
    value.forEach((item,i)=>validate(schema.items||{},item,`${path}[${i}]`));
  }
  if(schema.type==='number'&&(!Number.isFinite(value)||value<(schema.minimum??-Infinity)||value>(schema.maximum??Infinity)))fail('数字超出范围或不是有限数');
  if(schema.type==='boolean'&&typeof value!=='boolean')fail('需要布尔值');
  if(schema.type==='string') {
    if(typeof value!=='string'||value.length<(schema.minLength??0)||value.length>(schema.maxLength??Infinity))fail('字符串长度无效');
    if(schema.pattern&&!new RegExp(schema.pattern).test(value))fail('格式无效');
  }
}
