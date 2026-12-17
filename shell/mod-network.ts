import {net} from 'electron'

// net.fetch cancels manual redirects on this Electron build. Surface each location
// without following it; acquire() re-checks scheme and host before the next GET.
export const modRequest:typeof fetch=(input,init)=>new Promise<Response>((resolve,reject)=>{
  const req=net.request({url:String(input),method:'GET',redirect:'manual',credentials:'omit',useSessionCookies:false})
  const cancel=()=>{reject(Error('插件下载超时'));req.abort()}
  if(init?.signal?.aborted)return cancel()
  init?.signal?.addEventListener('abort',cancel,{once:true})
  req.once('close',()=>init?.signal?.removeEventListener('abort',cancel))
  req.once('error',reject)
  req.once('redirect',(status,_method,location)=>{
    resolve(new Response(null,{status,headers:{location}}))
    req.abort()
  })
  req.once('response',res=>{
    if(res.statusCode!==200){reject(Error('上游下载失败，HTTP '+res.statusCode));req.abort();return}
    let size=0
    const chunks:Buffer[]=[]
    res.on('error',reject)
    res.on('aborted',()=>reject(Error('上游中断下载')))
    res.on('data',b=>{
      if((size+=b.length)>48*1024*1024){reject(Error('下载超限'));req.abort()}
      else chunks.push(b)
    })
    res.on('end',()=>resolve(new Response(Buffer.concat(chunks))))
  })
  req.end()
})
