package branding

import (
	"context"
	"strings"
	"testing"
)

type skinSettings map[string]string

func (s skinSettings) Get(_ context.Context, k string) (string, error) { return s[k], nil }
func (s skinSettings) Set(_ context.Context, k, v string) error        { s[k] = v; return nil }

func TestWebSkinRoundtrip(t *testing.T) {
	settings := skinSettings{}
	svc := NewService(settings, nil)
	before := svc.Load(t.Context()).RenderKey()
	for _, choice := range []string{"", "abyss", "default", "abyss", "other", ""} {
		settings[KeyWebSkin] = choice
		s := svc.Load(t.Context())
		active := choice == "abyss"
		html := string(RenderIndexHTML([]byte(`<html data-theme="midnight-cinema"><head><title>Silo</title></head>`), s))
		if (s.RenderKey() != before) != active || strings.Contains(html, `data-silo-skin="abyss"`) != active || (s.WebSkin == "abyss") != active {
			t.Fatal(choice, html)
		}
	}
}
