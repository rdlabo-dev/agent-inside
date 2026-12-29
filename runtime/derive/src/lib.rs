//! Derive conversions for the internal turn records. Serde resolves field
//! names and attributes at build time. Only the concrete field operations
//! ship in the runtime. Raw inputs still use Serde's JSON parser.
use proc_macro::TokenStream;
use proc_macro2::TokenStream as Tokens;
use quote::quote;
use serde_derive_internals::{
    Ctxt, Derive,
    ast::{Container, Data, Field, Style},
    attr::{self, TagType},
};
use syn::{DeriveInput, parse_macro_input};

fn model(input: &DeriveInput, direction: Derive) -> syn::Result<Container<'_>> {
    let cx = Ctxt::new();
    let model = Container::from_ast(&cx, input, direction);
    cx.check()?;
    let model = model.ok_or_else(|| syn::Error::new_spanned(input, "expected a JSON record"))?;
    // A flattened field or an alias would require a different key lookup.
    for field in model.data.all_fields() {
        if field.attrs.flatten() || field.attrs.aliases().len() > 1 {
            return Err(syn::Error::new_spanned(
                field.original,
                "read flattened or aliased fields with Serde",
            ));
        }
    }
    Ok(model)
}

#[proc_macro_derive(FromValue, attributes(serde))]
pub fn from_value(input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as DeriveInput);
    let model = match model(&input, Derive::Deserialize) {
        Ok(model) => model,
        Err(error) => return error.into_compile_error().into(),
    };
    let ty = &model.ident;
    let strict = model.attrs.deny_unknown_fields();
    let body = match (&model.data, model.attrs.tag()) {
        (Data::Struct(Style::Struct, fields), _) => record(quote!(Self), fields, strict),
        (Data::Enum(variants), TagType::Internal { tag }) => {
            let arms = variants.iter().map(|variant| {
                let name = variant.attrs.name().deserialize_name();
                let ident = &variant.ident;
                let read = record(quote!(Self::#ident), &variant.fields, strict);
                quote!(#name => { #read })
            });
            quote! {
                let (tag, value) = crate::json::tagged(value, #tag)?;
                match tag.as_str() { #(#arms,)* _ => None }
            }
        }
        (Data::Enum(variants), TagType::External)
            if variants.iter().all(|v| matches!(v.style, Style::Unit)) =>
        {
            let arms = variants.iter().map(|v| {
                let name = v.attrs.name().deserialize_name();
                let ident = &v.ident;
                quote!(#name => Some(Self::#ident))
            });
            quote! { match crate::json::unit(value)?.as_str() { #(#arms,)* _ => None } }
        }
        _ => {
            return syn::Error::new_spanned(ty, "expected a record or a tagged record enum")
                .into_compile_error()
                .into();
        }
    };
    quote! {
        impl crate::types::FromValue for #ty {
            fn from_value(value: Option<serde_json::Value>) -> Option<Self> {
                let value = value?;
                #body
            }
        }
    }
    .into()
}

fn record(ctor: Tokens, fields: &[Field], strict: bool) -> Tokens {
    let mut names = Vec::new();
    let mut init = Vec::new();
    for field in fields {
        let member = &field.member;
        let name = field.attrs.name().deserialize_name();
        let read = if field.attrs.skip_deserializing() {
            quote!(Default::default())
        } else {
            names.push(name);
            let get = quote!(fields.remove(#name));
            let default = match field.attrs.default() {
                attr::Default::None => None,
                attr::Default::Default => Some(quote!(Default::default())),
                attr::Default::Path(path) => Some(quote!(#path())),
            };
            if let Some(default) = default {
                quote!(match #get { None => #default, v => crate::types::FromValue::from_value(v)? })
            } else {
                quote!(crate::types::FromValue::from_value(#get)?)
            }
        };
        init.push(quote!(#member: #read));
    }
    let check = strict.then(|| quote! { if !fields.is_empty() { return None; } });
    quote! {
        let mut fields = crate::json::fields(value, &[#(#names),*])?;
        let result = #ctor { #(#init),* };
        #check
        Some(result)
    }
}

#[proc_macro_derive(ToValue, attributes(serde))]
pub fn to_value(input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as DeriveInput);
    let model = match model(&input, Derive::Serialize) {
        Ok(model) => model,
        Err(error) => return error.into_compile_error().into(),
    };
    let ty = &model.ident;
    let arms = match &model.data {
        Data::Struct(Style::Struct, fields) => write_record(quote!(Self), fields, None),
        Data::Enum(variants) => {
            let mut arms = Tokens::new();
            for variant in variants {
                let ident = &variant.ident;
                let name = variant.attrs.name().serialize_name();
                arms.extend(match (variant.style, model.attrs.tag()) {
                    (Style::Unit, TagType::External) => quote!(Self::#ident => #name.into(),),
                    (Style::Struct, TagType::Internal { tag }) => {
                        write_record(quote!(Self::#ident), &variant.fields, Some((tag, name)))
                    }
                    _ => {
                        return syn::Error::new_spanned(ident, "unsupported JSON variant")
                            .into_compile_error()
                            .into();
                    }
                });
            }
            arms
        }
        _ => {
            return syn::Error::new_spanned(ty, "unsupported JSON type")
                .into_compile_error()
                .into();
        }
    };
    quote! {
        impl crate::types::ToValue for #ty {
            fn to_value(&self) -> serde_json::Value {
                match self { #arms }
            }
        }
    }
    .into()
}

fn write_record(pattern: Tokens, fields: &[Field], tag: Option<(&str, &str)>) -> Tokens {
    let mut members = Vec::new();
    let mut inserts = Tokens::new();
    if let Some((key, name)) = tag {
        inserts.extend(quote!(object.insert(#key.into(), #name.into());));
    }
    for field in fields.iter().filter(|f| !f.attrs.skip_serializing()) {
        let member = &field.member;
        members.push(member);
        let key = field.attrs.name().serialize_name();
        let insert = quote!(object.insert(#key.into(), crate::types::ToValue::to_value(#member)););
        if let Some(skip) = field.attrs.skip_serializing_if() {
            inserts.extend(quote!(if !(#skip)(#member) { #insert }));
        } else {
            inserts.extend(insert);
        }
    }
    quote! {
        #pattern { #(#members,)* .. } => {
            let mut object = serde_json::Map::new();
            #inserts
            serde_json::Value::Object(object)
        },
    }
}
