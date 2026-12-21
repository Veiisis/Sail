package branding

import "encoding/json"

// Only expose the supported presentation preferences on the public branding endpoint.
func mediaBarDefaults(raw string) string {
	if len(raw) == 0 || len(raw) > 1024 {
		return ""
	}
	var o struct {
		Look     string  `json:"look"`
		Height   float64 `json:"height"`
		Fade     int     `json:"fade"`
		Light    int     `json:"light"`
		Position int     `json:"position"`
		Seconds  int     `json:"seconds"`
		Logo     *bool   `json:"logo"`
		Details  *bool   `json:"details"`
		Overview *bool   `json:"overview"`
		Rotate   *bool   `json:"rotate"`
	}
	if json.Unmarshal([]byte(raw), &o) != nil || (o.Look != "Classic" && o.Look != "Cinematic") ||
		o.Height < 24 || o.Height > 46 || o.Fade < 0 || o.Fade > 85 || o.Light < 50 || o.Light > 115 ||
		o.Position < 0 || o.Position > 100 || o.Seconds < 4 || o.Seconds > 30 ||
		o.Logo == nil || o.Details == nil || o.Overview == nil || o.Rotate == nil {
		return ""
	}
	b, _ := json.Marshal(o)
	return string(b)
}
