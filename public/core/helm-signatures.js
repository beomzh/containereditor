// How each template function is called. Not translated: it is code.

export const SIGNATURES = Object.fromEntries(`
default FALLBACK VALUE|required "message" VALUE|fail "message"|empty VALUE|coalesce A B …|ternary YES NO CONDITION
quote VALUE|squote VALUE|toYaml VALUE|toJson VALUE|toPrettyJson VALUE|toRawJson VALUE|toToml VALUE|fromYaml TEXT|fromJson TEXT|fromYamlArray TEXT|fromJsonArray TEXT
nindent N TEXT|indent N TEXT|trim TEXT|trimAll "chars" TEXT|trimSuffix "-" TEXT|trimPrefix "-" TEXT|trunc N TEXT|abbrev N TEXT|substr FROM TO TEXT|repeat N TEXT|wrap N TEXT|nospace TEXT
lower TEXT|upper TEXT|title TEXT|snakecase TEXT|camelcase TEXT|kebabcase TEXT|replace "old" "new" TEXT|contains "part" TEXT|hasPrefix "pre" TEXT|hasSuffix "suf" TEXT
printf "%s" VALUE|print A …|println A …|cat A B|join "," LIST|split "," TEXT|splitList "," TEXT|toStrings LIST|toString VALUE
list A B …|dict "key" VALUE …|get DICT "key"|set DICT "key" VALUE|unset DICT "key"|hasKey DICT "key"|keys DICT|values DICT|merge DEST SRC|mergeOverwrite DEST SRC|deepCopy VALUE
pick DICT "key"|omit DICT "key"|pluck "key" DICT …|dig "a" "b" DEFAULT DICT|has ITEM LIST|first LIST|last LIST|rest LIST|initial LIST|append LIST ITEM|concat LIST LIST|without LIST ITEM|compact LIST|reverse LIST|uniq LIST|sortAlpha LIST|until N|untilStep FROM TO STEP
b64enc TEXT|b64dec TEXT|b32enc TEXT|sha1sum TEXT|sha256sum TEXT|randAlphaNum N|genCA "name" DAYS|htpasswd "user" "password"|uuidv4
lookup "v1" "Secret" "namespace" "name"|tpl TEXT CONTEXT|semver TEXT|semverCompare ">=1.25" VERSION|kindIs "string" VALUE|kindOf VALUE|typeIs "int" VALUE|typeOf VALUE|deepEqual A B
len VALUE|eq A B|ne A B|lt A B|le A B|gt A B|ge A B|and A B|or A B|not A
add A B|sub A B|mul A B|div A B|mod A B|max A B|min A B|floor N|ceil N|int VALUE|int64 VALUE|float64 VALUE|atoi TEXT
regexMatch "re" TEXT|regexFind "re" TEXT|regexSplit "re" TEXT N|regexReplaceAll "re" TEXT "new"|now|date "2006-01-02" TIME|toDate "2006-01-02" TEXT|dateModify "-1h" TIME|unixEpoch TIME
base PATH|dir PATH|ext PATH|clean PATH|urlParse URL
`.trim().split(/[|\n]/).map((line) => [line.split(' ')[0], line]));
