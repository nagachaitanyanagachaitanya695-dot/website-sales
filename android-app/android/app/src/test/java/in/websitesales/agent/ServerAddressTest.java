package in.websitesales.agent;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class ServerAddressTest {

    @Test
    public void acceptsWhatPeopleType() {
        assertEquals("https://sales.shop.in", ServerAddress.clean("  Sales.Shop.in/ "));
        assertEquals("https://sales.shop.in", ServerAddress.clean("https://sales.shop.in/login?x=1"));
        assertEquals("https://sales.shop.in:8443", ServerAddress.clean("sales.shop.in:8443"));
    }

    @Test
    public void refusesUnsafeOrBroken() {
        for (String bad : new String[] { "", "hello", "my shop.in", "http://sales.shop.in", "javascript://a.b/x", "https://good.in@evil.in", "file:///etc/hosts" }) {
            assertNull(bad, ServerAddress.clean(bad));
        }
        assertNull(ServerAddress.clean(null));
    }
}
