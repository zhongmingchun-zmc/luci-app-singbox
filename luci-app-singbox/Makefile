include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-singbox
PKG_VERSION:=0.1.0
PKG_RELEASE:=71
PKG_LICENSE:=MIT

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-singbox
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=SingBox configuration manager for OpenWrt
  DEPENDS:=+luci-base +rpcd +jsonfilter +curl +ca-bundle +ucode +conntrack +tcpdump
  PKGARCH:=all
endef

define Package/luci-app-singbox/conffiles
/etc/config/singbox
endef

define Build/Compile
endef

define Package/luci-app-singbox/install
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/singbox
	$(INSTALL_DATA) ./htdocs/luci-static/resources/view/singbox/overview.js $(1)/www/luci-static/resources/view/singbox/
	$(INSTALL_DATA) ./htdocs/luci-static/resources/view/singbox/icon.svg $(1)/www/luci-static/resources/view/singbox/
	$(INSTALL_DIR) $(1)/etc/config $(1)/etc/init.d
	$(INSTALL_CONF) ./root/etc/config/singbox $(1)/etc/config/
	$(INSTALL_BIN) ./root/etc/init.d/singbox $(1)/etc/init.d/
	$(INSTALL_DIR) $(1)/usr/libexec/singbox $(1)/usr/libexec/rpcd
	$(INSTALL_BIN) ./root/usr/libexec/singbox/*.sh $(1)/usr/libexec/singbox/
	$(INSTALL_DATA) ./root/usr/libexec/singbox/*.uc $(1)/usr/libexec/singbox/
	$(INSTALL_BIN) ./root/usr/libexec/rpcd/singbox $(1)/usr/libexec/rpcd/
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) ./root/usr/share/luci/menu.d/*.json $(1)/usr/share/luci/menu.d/
	$(INSTALL_DATA) ./root/usr/share/rpcd/acl.d/*.json $(1)/usr/share/rpcd/acl.d/
endef

define Package/luci-app-singbox/preinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] && exit 0
if [ "$$PKG_UPGRADE" = 1 ] && [ -x /etc/init.d/singbox ]; then
 mkdir -p /etc/singbox
 if /etc/init.d/singbox enabled >/dev/null 2>&1; then
  : > /etc/singbox/restore-enabled
 fi
 if ubus -S call service list '{"name":"singbox"}' 2>/dev/null | jsonfilter -e '@.*.instances.*.pid' | grep -q '[0-9]'; then
  /usr/libexec/singbox/control.sh stop >/dev/null 2>&1 || :
 fi
 /etc/init.d/singbox disable >/dev/null 2>&1 || :
fi
exit 0
endef

define Package/luci-app-singbox/postinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] && exit 0
umask 077
mkdir -p /etc/singbox/configs /etc/singbox/backups /var/run/singbox/uploads
chmod 700 /etc/singbox /etc/singbox/configs /etc/singbox/backups /var/run/singbox /var/run/singbox/uploads
if [ -f /etc/singbox/migration-uci ]; then
 cp /etc/singbox/migration-uci /etc/config/singbox || exit 1
 rm -f /etc/singbox/migration-uci
fi
chmod 600 /etc/config/singbox
if [ ! -f /etc/singbox/install-state ]; then
 : > /etc/singbox/install-state
 chmod 600 /etc/singbox/install-state
fi
auto=$$(uci -q get singbox.main.auto_update 2>/dev/null || echo 0)
times=$$(uci -q get singbox.main.update_cron 2>/dev/null || :)
if [ -z "$$times" ]; then
 legacy=$$(uci -q get singbox.main.update_times 2>/dev/null || :)
 times='0 9,19 * * *'
 [ "$$legacy" = '09:00,19:00' ] || auto=0
fi
delay=$$(uci -q get singbox.main.startup_delay 2>/dev/null || :)
case "$$delay" in ''|*[!0-9]*) delay=10;; esac
if [ "$$delay" -gt 300 ]; then delay=10; fi
panel=$$(uci -q get singbox.main.panel_url 2>/dev/null || :)
boot=0
/etc/init.d/singbox enabled >/dev/null 2>&1 && boot=1
if [ -f /etc/singbox/restore-enabled ]; then boot=1; rm -f /etc/singbox/restore-enabled; fi
if [ ! -f /etc/singbox/boot-default-enabled ]; then
 boot=1
 : > /etc/singbox/boot-default-enabled
 chmod 600 /etc/singbox/boot-default-enabled
fi
if [ "$$boot" = 1 ]; then /etc/init.d/singbox enable >/dev/null 2>&1 || :; else /etc/init.d/singbox disable >/dev/null 2>&1 || :; fi
/usr/libexec/singbox/control.sh apply-settings "$$auto" "$$times" "$$delay" "$$panel" "$$boot" >/dev/null 2>&1 || :
/usr/libexec/singbox/score.sh init >/dev/null 2>&1 || :
rm -f /etc/singbox/restore-running
/usr/libexec/singbox/control.sh stop >/dev/null 2>&1 || :
/etc/init.d/rpcd reload >/dev/null 2>&1 || :
rm -f /tmp/luci-indexcache
exit 0
endef

define Package/luci-app-singbox/prerm
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] && exit 0
[ ! -x /usr/libexec/singbox/direct.sh ] || /usr/libexec/singbox/direct.sh cleanup >/dev/null 2>&1 || :
/usr/libexec/singbox/control.sh stop >/dev/null 2>&1 || :
/etc/init.d/singbox disable >/dev/null 2>&1 || :
if [ -f /etc/crontabs/root ]; then
 sed '/# singbox-managed$$/d; /# singbox-log-managed$$/d; /# singbox-score-managed$$/d' /etc/crontabs/root > /etc/crontabs/root.sb-tmp
 chmod 600 /etc/crontabs/root.sb-tmp
 mv -f /etc/crontabs/root.sb-tmp /etc/crontabs/root
 /etc/init.d/cron reload >/dev/null 2>&1 || :
fi
rm -f /etc/singbox/install-state /etc/singbox/restore-running /etc/singbox/restore-enabled /etc/singbox/boot-default-enabled
exit 0
endef

$(eval $(call BuildPackage,luci-app-singbox))
