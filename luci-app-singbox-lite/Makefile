include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-singbox-lite
PKG_VERSION:=0.1.0
PKG_RELEASE:=5
PKG_LICENSE:=MIT

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-singbox-lite
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=SingBox configuration manager for iStoreOS
  DEPENDS:=+luci-base +rpcd +jsonfilter +curl +ca-bundle
  PKGARCH:=all
endef

define Package/luci-app-singbox-lite/conffiles
/etc/config/singbox-lite
endef

define Build/Compile
endef

define Package/luci-app-singbox-lite/install
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/singbox-lite
	$(INSTALL_DATA) ./htdocs/luci-static/resources/view/singbox-lite/overview.js $(1)/www/luci-static/resources/view/singbox-lite/
	$(INSTALL_DIR) $(1)/etc/config $(1)/etc/init.d
	$(INSTALL_CONF) ./root/etc/config/singbox-lite $(1)/etc/config/
	$(INSTALL_BIN) ./root/etc/init.d/singbox-lite $(1)/etc/init.d/
	$(INSTALL_DIR) $(1)/usr/libexec/singbox-lite $(1)/usr/libexec/rpcd
	$(INSTALL_BIN) ./root/usr/libexec/singbox-lite/*.sh $(1)/usr/libexec/singbox-lite/
	$(INSTALL_BIN) ./root/usr/libexec/rpcd/singbox-lite $(1)/usr/libexec/rpcd/
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) ./root/usr/share/luci/menu.d/*.json $(1)/usr/share/luci/menu.d/
	$(INSTALL_DATA) ./root/usr/share/rpcd/acl.d/*.json $(1)/usr/share/rpcd/acl.d/
endef

define Package/luci-app-singbox-lite/preinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] && exit 0
if [ "$$PKG_UPGRADE" = 1 ]; then
 mkdir -p /etc/singbox-lite
 if /etc/init.d/singbox-lite enabled >/dev/null 2>&1; then
  : > /etc/singbox-lite/restore-enabled
 fi
 if ubus -S call service list '{"name":"singbox-lite"}' 2>/dev/null | jsonfilter -e '@.*.instances.*.pid' | grep -q '[0-9]'; then
  : > /etc/singbox-lite/restore-running
  /usr/libexec/singbox-lite/control.sh stop >/dev/null 2>&1 || :
 fi
 /etc/init.d/singbox-lite disable >/dev/null 2>&1 || :
fi
exit 0
endef

define Package/luci-app-singbox-lite/postinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] && exit 0
umask 077
mkdir -p /etc/singbox-lite/configs /etc/singbox-lite/backups /var/run/singbox-lite/uploads
chmod 700 /etc/singbox-lite /etc/singbox-lite/configs /etc/singbox-lite/backups /var/run/singbox-lite /var/run/singbox-lite/uploads
chmod 600 /etc/config/singbox-lite
if [ ! -f /etc/singbox-lite/install-state ]; then
 /etc/init.d/singbox-lite disable >/dev/null 2>&1 || :
 : > /etc/singbox-lite/install-state
 chmod 600 /etc/singbox-lite/install-state
fi
if [ -f /etc/singbox-lite/restore-enabled ]; then
 rm -f /etc/singbox-lite/restore-enabled
 /etc/init.d/singbox-lite enable >/dev/null 2>&1 || :
fi
if [ -f /etc/singbox-lite/restore-running ]; then
 rm -f /etc/singbox-lite/restore-running
 /usr/libexec/singbox-lite/control.sh start >/dev/null 2>&1 || :
fi
auto=$$(uci -q get singbox-lite.main.auto_update 2>/dev/null || echo 0)
times=$$(uci -q get singbox-lite.main.update_cron 2>/dev/null || :)
if [ -z "$$times" ]; then
 legacy=$$(uci -q get singbox-lite.main.update_times 2>/dev/null || :)
 [ "$$legacy" != '09:00,19:00' ] || times='0 9,19 * * *'
fi
delay=$$(uci -q get singbox-lite.main.startup_delay 2>/dev/null || echo 10)
panel=$$(uci -q get singbox-lite.main.panel_url 2>/dev/null || :)
boot=0
/etc/init.d/singbox-lite enabled >/dev/null 2>&1 && boot=1
[ -z "$$times" ] || /usr/libexec/singbox-lite/control.sh apply-settings "$$auto" "$$times" "$$delay" "$$panel" "$$boot" >/dev/null 2>&1 || :
/etc/init.d/rpcd restart >/dev/null 2>&1 || :
rm -f /tmp/luci-indexcache
exit 0
endef

define Package/luci-app-singbox-lite/prerm
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] && exit 0
/usr/libexec/singbox-lite/control.sh stop >/dev/null 2>&1 || :
/etc/init.d/singbox-lite disable >/dev/null 2>&1 || :
if [ -f /etc/crontabs/root ]; then
 sed '/# singbox-lite-managed$$/d' /etc/crontabs/root > /etc/crontabs/root.sbl-tmp
 chmod 600 /etc/crontabs/root.sbl-tmp
 mv -f /etc/crontabs/root.sbl-tmp /etc/crontabs/root
 /etc/init.d/cron reload >/dev/null 2>&1 || :
fi
rm -f /etc/singbox-lite/install-state /etc/singbox-lite/restore-running /etc/singbox-lite/restore-enabled
exit 0
endef

$(eval $(call BuildPackage,luci-app-singbox-lite))
