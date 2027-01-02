// Reject unsupported shapes before invoking the archived renderer.
fn normalize(s:&Value,name:&str,opt:bool,depth:usize)->Option<Value>{
    if depth>24 {return None}
    let obj=s.as_object()?;
    if let Some(branches)=obj.get("anyOf"){
        let a=branches.as_array()?;
        if a.len()!=2 || obj.keys().any(|k| !matches!(k.as_str(),"anyOf"|"description")) {return None}
        let index=a.iter().position(|x|x==&serde_json::json!({"type":"null"}))?;
        let mut inner=normalize(&a[1-index],name,opt,depth+1)?;
        if inner["nullable"]==true {return None}
        inner["nullable"]=true.into();
        if let Some(doc)=obj.get("description"){
            if !inner["doc"].is_null() || doc.as_str()?.contains(['\r','\n']) {return None}
            inner["doc"]=doc.clone();
        }
        return Some(inner)
    }
    let t=s["type"].as_str()?;
    let mut children=Vec::new();
    for (k,v) in obj {
        match k.as_str(){
            "type"=>(),
            "description" if !v.as_str()?.contains(['\r','\n'])=>(),
            "properties"|"required" if t=="object"=>(),
            "additionalProperties" if t=="object" && v==false=>(),
            "items" if t=="array"=>(),
            _=>return None,
        }
    }
    match t{
        "object"=>{
            let props=s["properties"].as_object()?;
            let required=match obj.get("required"){Some(x)=>x.as_array()?.as_slice(),None=>&[]};
            for (i,k) in required.iter().enumerate(){
                if !props.contains_key(k.as_str()?) || required[..i].contains(k){return None}
            }
            for (key,v) in props{
                children.push(normalize(v,key,!required.iter().any(|x|x==key),depth+1)?);
            }
        },
        "array"=>{
            let item=normalize(&s["items"],"",false,depth+1)?;
            if !item["doc"].is_null() {return None}
            children.push(item)
        },
        "number"|"string"|"integer"|"boolean"=>(),
        _=>return None
    }
    Some(serde_json::json!({"name":name,"type":t,"children":children,"optional":opt,"nullable":false,"doc":s["description"]}))
}
pub fn smaller(source:&str)->Option<String>{
    if source.len()>65536 {return None}
    let root=normalize(&serde_json::from_str(source).ok()?,"",false,0)?;
    let text=render::<b'E'>(&root);
    (Value::String(text.clone()).to_string().len()<Value::String(source.into()).to_string().len()).then_some(text)
}
