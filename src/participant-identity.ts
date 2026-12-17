// An organization alone identifies an institutional participation. Anonymous records have neither field.
export function hasParticipantIdentity(p:{name:string;organization:string}|null|undefined){
 return !!p?.organization.trim();
}
