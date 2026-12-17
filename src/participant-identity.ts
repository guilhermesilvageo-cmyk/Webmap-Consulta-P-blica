export const INDIVIDUAL_ORGANIZATION="Participação individual";

// Existing records can contain both a person's name and an organization.
// Organization-only records are identified too; anonymous records have neither.
export function hasParticipantIdentity(p:{name:string;organization:string}|null|undefined){
 return !!p?.organization.trim()&&(p.organization!==INDIVIDUAL_ORGANIZATION||!!p.name.trim());
}
