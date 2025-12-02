const { Client, GatewayIntentBits, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMessageReactions,
  ],
  partials: ['CHANNEL', 'MESSAGE', 'REACTION'], // Required for DMs and reactions
});

// Storage
const afkUsers = new Map(); // userId -> { reason, timestamp }
const countingChannels = new Map(); // guildId -> { channelId, currentNumber, lastUserId }
const applicationChannels = new Map(); // guildId -> channelId
const applicationRoles = new Map(); // guildId -> [roleId1, roleId2, ...]
const applicationPingRoles = new Map(); // guildId -> roleId (role to ping when app submitted)
const applicationReviewRoles = new Map(); // guildId -> roleId (role that can accept/deny)
const activeApplications = new Map(); // userId -> { guildId, step, answers }

const DATA_DIR = path.join(__dirname, 'data');
const AFK_FILE = path.join(DATA_DIR, 'afk.json');
const COUNTING_FILE = path.join(DATA_DIR, 'counting.json');
const APPLICATIONS_FILE = path.join(DATA_DIR, 'applications.json');
const APP_ROLES_FILE = path.join(DATA_DIR, 'app_roles.json');
const APP_PING_ROLES_FILE = path.join(DATA_DIR, 'app_ping_roles.json');
const APP_REVIEW_ROLES_FILE = path.join(DATA_DIR, 'app_review_roles.json');

const PREFIX = '!';

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR);
}

// Load data from files
function loadData() {
  try {
    if (fs.existsSync(AFK_FILE)) {
      const data = JSON.parse(fs.readFileSync(AFK_FILE, 'utf8'));
      Object.entries(data).forEach(([key, value]) => afkUsers.set(key, value));
    }
  } catch (error) {
    console.error('Error loading AFK data:', error);
  }

  try {
    if (fs.existsSync(COUNTING_FILE)) {
      const data = JSON.parse(fs.readFileSync(COUNTING_FILE, 'utf8'));
      Object.entries(data).forEach(([key, value]) => countingChannels.set(key, value));
    }
  } catch (error) {
    console.error('Error loading counting data:', error);
  }

  try {
    if (fs.existsSync(APPLICATIONS_FILE)) {
      const data = JSON.parse(fs.readFileSync(APPLICATIONS_FILE, 'utf8'));
      Object.entries(data).forEach(([key, value]) => applicationChannels.set(key, value));
    }
  } catch (error) {
    console.error('Error loading application data:', error);
  }

  try {
    if (fs.existsSync(APP_ROLES_FILE)) {
      const data = JSON.parse(fs.readFileSync(APP_ROLES_FILE, 'utf8'));
      Object.entries(data).forEach(([key, value]) => applicationRoles.set(key, value));
    }
  } catch (error) {
    console.error('Error loading application roles data:', error);
  }

  try {
    if (fs.existsSync(APP_PING_ROLES_FILE)) {
      const data = JSON.parse(fs.readFileSync(APP_PING_ROLES_FILE, 'utf8'));
      Object.entries(data).forEach(([key, value]) => applicationPingRoles.set(key, value));
    }
  } catch (error) {
    console.error('Error loading application ping roles data:', error);
  }

  try {
    if (fs.existsSync(APP_REVIEW_ROLES_FILE)) {
      const data = JSON.parse(fs.readFileSync(APP_REVIEW_ROLES_FILE, 'utf8'));
      Object.entries(data).forEach(([key, value]) => applicationReviewRoles.set(key, value));
    }
  } catch (error) {
    console.error('Error loading application review roles data:', error);
  }
}

// Save data to files
function saveData() {
  try {
    fs.writeFileSync(AFK_FILE, JSON.stringify(Object.fromEntries(afkUsers), null, 2));
  } catch (error) {
    console.error('Error saving AFK data:', error);
  }

  try {
    fs.writeFileSync(COUNTING_FILE, JSON.stringify(Object.fromEntries(countingChannels), null, 2));
  } catch (error) {
    console.error('Error saving counting data:', error);
  }

  try {
    fs.writeFileSync(APPLICATIONS_FILE, JSON.stringify(Object.fromEntries(applicationChannels), null, 2));
  } catch (error) {
    console.error('Error saving application data:', error);
  }

  try {
    fs.writeFileSync(APP_ROLES_FILE, JSON.stringify(Object.fromEntries(applicationRoles), null, 2));
  } catch (error) {
    console.error('Error saving application roles data:', error);
  }

  try {
    fs.writeFileSync(APP_PING_ROLES_FILE, JSON.stringify(Object.fromEntries(applicationPingRoles), null, 2));
  } catch (error) {
    console.error('Error saving application ping roles data:', error);
  }

  try {
    fs.writeFileSync(APP_REVIEW_ROLES_FILE, JSON.stringify(Object.fromEntries(applicationReviewRoles), null, 2));
  } catch (error) {
    console.error('Error saving application review roles data:', error);
  }
}

// Auto-save every 5 minutes
setInterval(saveData, 5 * 60 * 1000);

client.once('clientReady', () => {
  console.log(`Logged in as ${client.user.tag}`);
  loadData();
  console.log('Data loaded successfully');
});

client.on('messageCreate', async (message) => {
  if (message.author.bot) return;

  // Handle active staff applications in DMs
  if (message.channel.type === 1 && activeApplications.has(message.author.id)) {
    const appData = activeApplications.get(message.author.id);
    const questions = [
      'What is your name?',
      'How old are you?',
      'What timezone are you in?',
      'How many hours per week can you dedicate to staff duties?',
      'Do you have any previous moderation experience? If yes, please describe.',
      'Why do you want to become a staff member?',
      'How would you handle a situation where two members are arguing in chat?',
      'Is there anything else you\'d like us to know?'
    ];

    // Check if user wants to cancel
    if (message.content.toLowerCase() === 'cancel') {
      activeApplications.delete(message.author.id);
      return message.channel.send('❌ Your application has been cancelled.');
    }

    // Store the current answer (step is 1-indexed, answers array is 0-indexed)
    const currentQuestion = questions[appData.step - 1];
    appData.answers.push({ question: currentQuestion, answer: message.content });
    
    // Move to next question
    appData.step++;

    // Check if we've answered all questions
    if (appData.step > questions.length) {
      // Application complete - submit it
      const guild = client.guilds.cache.get(appData.guildId);
      const appChannel = applicationChannels.get(appData.guildId);
      
      if (guild && appChannel) {
        const channel = guild.channels.cache.get(appChannel);
        if (channel) {
          const embed = new EmbedBuilder()
            .setColor('#00ff00')
            .setTitle('📝 New Staff Application')
            .setDescription(`**Applicant:** ${message.author.tag} (${message.author.id})`)
            .setThumbnail(message.author.displayAvatarURL())
            .setFooter({ text: 'React with ✅ to accept or ❌ to deny' })
            .setTimestamp();

          appData.answers.forEach((qa, index) => {
            embed.addFields({ name: `${index + 1}. ${qa.question}`, value: qa.answer || 'No answer provided' });
          });

          try {
            const appMessage = await channel.send({ embeds: [embed] });
            // Add reactions for accept/deny
            await appMessage.react('✅');
            await appMessage.react('❌');
            
            // Ping the notification role if set
            const pingRoleId = applicationPingRoles.get(appData.guildId);
            if (pingRoleId) {
              const pingRole = guild.roles.cache.get(pingRoleId);
              if (pingRole) {
                await channel.send(`${pingRole} - New application submitted!`);
              }
            }
            
            await message.channel.send('✅ **Your application has been submitted successfully!**\n\nOur staff team will review it shortly. Thank you for applying!');
          } catch (error) {
            console.error('Error sending application:', error);
            await message.channel.send('❌ Error: Could not submit your application. Please contact an administrator.');
          }
        } else {
          await message.channel.send('❌ Error: Application channel not found. Please contact an administrator.');
        }
      } else {
        await message.channel.send('❌ Error: Could not submit application. Please contact an administrator.');
      }

      activeApplications.delete(message.author.id);
      return;
    }

    // Ask the next question
    try {
      await message.channel.send(`✅ Answer recorded!\n\n**Question ${appData.step}/${questions.length}:**\n${questions[appData.step - 1]}`);
    } catch (error) {
      console.error('Error sending next question:', error);
      activeApplications.delete(message.author.id);
      await message.channel.send('❌ An error occurred. Please try starting your application again.');
    }
    
    return;
  }

  // Check if user is returning from AFK
  if (afkUsers.has(message.author.id)) {
    const afkData = afkUsers.get(message.author.id);
    afkUsers.delete(message.author.id);
    saveData();
    message.reply(`Welcome back! You were AFK for: ${afkData.reason}`);
  }

  // Check if someone mentioned an AFK user
  message.mentions.users.forEach(user => {
    if (afkUsers.has(user.id)) {
      const afkData = afkUsers.get(user.id);
      const timeAgo = Math.floor((Date.now() - afkData.timestamp) / 1000 / 60);
      message.reply(`${user.username} is currently AFK: ${afkData.reason} (${timeAgo} minutes ago)`);
    }
  });

  // Handle counting channel
  const countingData = countingChannels.get(message.guild.id);
  if (countingData && message.channel.id === countingData.channelId) {
    const num = parseInt(message.content);
    
    if (isNaN(num)) {
      return message.delete().catch(() => {});
    }

    if (num === countingData.currentNumber + 1) {
      countingData.currentNumber = num;
      countingData.lastUserId = message.author.id;
      message.react('✅').catch(() => {});
      saveData();
    } else {
      await message.delete().catch(() => {});
      message.channel.send(`⚠️ Wrong number! Expected ${countingData.currentNumber + 1}, got ${num}. Current count: ${countingData.currentNumber}`).then(msg => {
        setTimeout(() => msg.delete().catch(() => {}), 5000);
      });
    }
    return;
  }

  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/ +/);
  const command = args.shift().toLowerCase();

  // AFK Command
  if (command === 'afk') {
    const reason = args.join(' ') || 'No reason provided';
    afkUsers.set(message.author.id, { reason, timestamp: Date.now() });
    saveData();
    message.reply(`You are now AFK: ${reason}`);
  }

  // Set Counting Channel Command
  if (command === 'setcounting') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
      return message.reply('❌ You need the "Manage Channels" permission to use this command.');
    }

    const channel = message.mentions.channels.first() || message.channel;
    countingChannels.set(message.guild.id, {
      channelId: channel.id,
      currentNumber: 0,
      lastUserId: null,
    });
    saveData();
    message.reply(`✅ Counting channel set to ${channel}. Start counting from 1!`);
  }

  // Set Application Channel Command
  if (command === 'setapplications') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return message.reply('❌ You need the "Manage Server" permission to use this command.');
    }

    const channel = message.mentions.channels.first() || message.channel;
    applicationChannels.set(message.guild.id, channel.id);
    saveData();
    message.reply(`✅ Staff applications will now be sent to ${channel}. Users can apply using !apply`);
  }

  // Set Application Roles Command
  if (command === 'setapproles') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return message.reply('❌ You need the "Manage Server" permission to use this command.');
    }

    const roles = message.mentions.roles;
    if (roles.size === 0) {
      return message.reply('❌ Please mention at least one role to give to accepted applicants.\nExample: `!setapproles @Staff @Moderator`');
    }

    const roleIds = Array.from(roles.keys());
    applicationRoles.set(message.guild.id, roleIds);
    saveData();

    const roleList = roles.map(r => r.name).join(', ');
    message.reply(`✅ Accepted applicants will now receive the following role(s): ${roleList}`);
  }

  // Set Application Ping Role Command
  if (command === 'setappingrole') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return message.reply('❌ You need the "Manage Server" permission to use this command.');
    }

    const role = message.mentions.roles.first();
    if (!role) {
      return message.reply('❌ Please mention a role to ping when applications are submitted.\nExample: `!setappingrole @Application Reviewers`');
    }

    applicationPingRoles.set(message.guild.id, role.id);
    saveData();
    message.reply(`✅ Will now ping ${role} when new applications are submitted.`);
  }

  // Set Application Review Role Command
  if (command === 'setappreviewrole') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return message.reply('❌ You need the "Manage Server" permission to use this command.');
    }

    const role = message.mentions.roles.first();
    if (!role) {
      return message.reply('❌ Please mention a role that can accept/deny applications.\nExample: `!setappreviewrole @Staff Manager`');
    }

    applicationReviewRoles.set(message.guild.id, role.id);
    saveData();
    message.reply(`✅ ${role} members can now accept/deny applications.`);
  }

  // View Application Settings Command
  if (command === 'appconfig') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return message.reply('❌ You need the "Manage Server" permission to use this command.');
    }

    const appChannel = applicationChannels.get(message.guild.id);
    const appRoles = applicationRoles.get(message.guild.id);
    const pingRole = applicationPingRoles.get(message.guild.id);
    const reviewRole = applicationReviewRoles.get(message.guild.id);

    const embed = new EmbedBuilder()
      .setColor('#0099ff')
      .setTitle('📋 Application Configuration')
      .setDescription('Current application system settings:');

    if (appChannel) {
      const channel = message.guild.channels.cache.get(appChannel);
      embed.addFields({ name: 'Application Channel', value: channel ? channel.toString() : 'Not found' });
    } else {
      embed.addFields({ name: 'Application Channel', value: 'Not set' });
    }

    if (appRoles && appRoles.length > 0) {
      const roleNames = appRoles.map(rId => {
        const role = message.guild.roles.cache.get(rId);
        return role ? role.name : 'Unknown Role';
      }).join(', ');
      embed.addFields({ name: 'Roles on Accept', value: roleNames });
    } else {
      embed.addFields({ name: 'Roles on Accept', value: 'None set' });
    }

    if (pingRole) {
      const role = message.guild.roles.cache.get(pingRole);
      embed.addFields({ name: 'Ping Role', value: role ? role.toString() : 'Not found' });
    } else {
      embed.addFields({ name: 'Ping Role', value: 'None set' });
    }

    if (reviewRole) {
      const role = message.guild.roles.cache.get(reviewRole);
      embed.addFields({ name: 'Review Role', value: role ? role.toString() : 'Not found (admins only)' });
    } else {
      embed.addFields({ name: 'Review Role', value: 'Not set (admins only)' });
    }

    message.reply({ embeds: [embed] });
  }

  // Apply Command
  if (command === 'apply') {
    if (!applicationChannels.has(message.guild.id)) {
      return message.reply('❌ Staff applications are not set up on this server yet.');
    }

    if (activeApplications.has(message.author.id)) {
      return message.reply('❌ You already have an active application in progress. Please check your DMs!');
    }

    try {
      await message.author.send('📝 **Staff Application Started!**\n\nPlease answer the following questions honestly. Type `cancel` at any time to cancel your application.\n\n**Question 1/8:**\nWhat is your name?');
      
      activeApplications.set(message.author.id, {
        guildId: message.guild.id,
        step: 1,
        answers: []
      });

      message.reply('✅ Check your DMs to start your staff application!');
    } catch (error) {
      message.reply('❌ I couldn\'t DM you! Please enable DMs from server members and try again.');
    }
  }

  // Kick Command
  if (command === 'kick') {
    if (!message.member.permissions.has(PermissionFlagsBits.KickMembers)) {
      return message.reply('❌ You need the "Kick Members" permission to use this command.');
    }

    const member = message.mentions.members.first();
    if (!member) return message.reply('❌ Please mention a user to kick.');

    const reason = args.slice(1).join(' ') || 'No reason provided';

    try {
      await member.kick(reason);
      message.reply(`✅ ${member.user.tag} has been kicked. Reason: ${reason}`);
    } catch (error) {
      message.reply('❌ I cannot kick this user.');
    }
  }

  // Ban Command
  if (command === 'ban') {
    if (!message.member.permissions.has(PermissionFlagsBits.BanMembers)) {
      return message.reply('❌ You need the "Ban Members" permission to use this command.');
    }

    const member = message.mentions.members.first();
    if (!member) return message.reply('❌ Please mention a user to ban.');

    const reason = args.slice(1).join(' ') || 'No reason provided';

    try {
      await member.ban({ reason });
      message.reply(`✅ ${member.user.tag} has been banned. Reason: ${reason}`);
    } catch (error) {
      message.reply('❌ I cannot ban this user.');
    }
  }

  // Timeout/Mute Command
  if (command === 'timeout' || command === 'mute') {
    if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      return message.reply('❌ You need the "Timeout Members" permission to use this command.');
    }

    const member = message.mentions.members.first();
    if (!member) return message.reply('❌ Please mention a user to timeout.');

    const duration = parseInt(args[1]);
    if (isNaN(duration) || duration < 1) {
      return message.reply('❌ Please specify a valid duration in minutes (e.g., !timeout @user 10).');
    }

    const reason = args.slice(2).join(' ') || 'No reason provided';

    try {
      await member.timeout(duration * 60 * 1000, reason);
      message.reply(`✅ ${member.user.tag} has been timed out for ${duration} minutes. Reason: ${reason}`);
    } catch (error) {
      message.reply('❌ I cannot timeout this user.');
    }
  }

  // Purge/Clear Messages Command
  if (command === 'purge' || command === 'clear') {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      return message.reply('❌ You need the "Manage Messages" permission to use this command.');
    }

    const amount = parseInt(args[0]);
    if (isNaN(amount) || amount < 1 || amount > 100) {
      return message.reply('❌ Please specify a number between 1 and 100.');
    }

    try {
      const deleted = await message.channel.bulkDelete(amount + 1, true);
      message.channel.send(`✅ Deleted ${deleted.size - 1} messages.`).then(msg => {
        setTimeout(() => msg.delete().catch(() => {}), 5000);
      });
    } catch (error) {
      message.reply('❌ Could not delete messages. They might be older than 14 days.');
    }
  }

  // Help Command
  if (command === 'help') {
    const embed = new EmbedBuilder()
      .setColor('#0099ff')
      .setTitle('Bot Commands')
      .setDescription('Here are all available commands:')
      .addFields(
        { name: '**AFK Commands**', value: '`!afk [reason]` - Set yourself as AFK\n' },
        { name: '**Counting Commands**', value: '`!setcounting [#channel]` - Set a counting channel\n' },
        { name: '**Application Commands**', value: 
          '`!setapplications [#channel]` - Set where applications are sent\n' +
          '`!setapproles @Role1 @Role2...` - Set role(s) given when accepted\n' +
          '`!setappingrole @Role` - Set role to ping on new applications\n' +
          '`!setappreviewrole @Role` - Set role that can accept/deny apps\n' +
          '`!appconfig` - View application settings\n' +
          '`!apply` - Start a staff application (via DM)\n' +
          '*React with ✅ to accept or ❌ to deny applications*\n'
        },
        { name: '**Moderation Commands**', value: 
          '`!kick @user [reason]` - Kick a member\n' +
          '`!ban @user [reason]` - Ban a member\n' +
          '`!timeout @user <minutes> [reason]` - Timeout a member\n' +
          '`!purge <amount>` - Delete messages (1-100)\n'
        }
      )
      .setFooter({ text: 'Prefix: !' });

    message.reply({ embeds: [embed] });
  }
});

// Handle reactions for application accept/deny
client.on('messageReactionAdd', async (reaction, user) => {
  if (user.bot) return;

  // Fetch partial reactions
  if (reaction.partial) {
    try {
      await reaction.fetch();
    } catch (error) {
      console.error('Error fetching reaction:', error);
      return;
    }
  }

  const message = reaction.message;
  
  // Check if this is an application message
  if (message.embeds.length === 0) return;
  const embed = message.embeds[0];
  if (!embed.title || !embed.title.includes('Staff Application')) return;

  // Check if reactor has permissions
  const member = message.guild.members.cache.get(user.id);
  if (!member) return;

  // Check if user has permission to review applications
  const reviewRoleId = applicationReviewRoles.get(message.guild.id);
  let hasPermission = member.permissions.has(PermissionFlagsBits.ManageGuild);
  
  if (reviewRoleId) {
    const reviewRole = message.guild.roles.cache.get(reviewRoleId);
    if (reviewRole && member.roles.cache.has(reviewRoleId)) {
      hasPermission = true;
    }
  }

  if (!hasPermission) {
    return;
  }

  // Extract applicant ID from embed
  const description = embed.description;
  const idMatch = description.match(/\((\d+)\)/);
  if (!idMatch) return;
  
  const applicantId = idMatch[1];
  const applicant = await message.guild.members.fetch(applicantId).catch(() => null);

  if (!applicant) {
    return message.channel.send('❌ Could not find the applicant in this server.');
  }

  // Handle accept
  if (reaction.emoji.name === '✅') {
    const roles = applicationRoles.get(message.guild.id);
    
    if (roles && roles.length > 0) {
      try {
        await applicant.roles.add(roles);
        const roleNames = roles.map(rId => {
          const role = message.guild.roles.cache.get(rId);
          return role ? role.name : 'Unknown';
        }).join(', ');
        
        message.channel.send(`✅ **Application Accepted** by ${user}\nGave ${applicant} the following role(s): ${roleNames}`);
        
        // Try to DM the applicant
        try {
          await applicant.send(`🎉 **Congratulations!** Your staff application for **${message.guild.name}** has been accepted!`);
        } catch (error) {
          console.log('Could not DM applicant');
        }
      } catch (error) {
        console.error('Error adding roles:', error);
        message.channel.send('❌ Error: Could not add roles to the applicant. Check bot permissions.');
      }
    } else {
      message.channel.send(`✅ **Application Accepted** by ${user}\nNo roles configured. Use \`!setapproles @Role\` to set roles.`);
      
      try {
        await applicant.send(`🎉 **Congratulations!** Your staff application for **${message.guild.name}** has been accepted!`);
      } catch (error) {
        console.log('Could not DM applicant');
      }
    }
    
    // Update embed color to show it's been handled
    const newEmbed = EmbedBuilder.from(embed).setColor('#00ff00');
    message.edit({ embeds: [newEmbed] });
  }

  // Handle deny
  if (reaction.emoji.name === '❌') {
    message.channel.send(`❌ **Application Denied** by ${user}\nApplicant: ${applicant}`);
    
    // Try to DM the applicant
    try {
      await applicant.send(`😔 Thank you for applying to **${message.guild.name}**. Unfortunately, your application has not been accepted at this time. Feel free to reapply in the future!`);
    } catch (error) {
      console.log('Could not DM applicant');
    }
    
    // Update embed color to show it's been handled
    const newEmbed = EmbedBuilder.from(embed).setColor('#ff0000');
    message.edit({ embeds: [newEmbed] });
  }
});

// Save data on shutdown
process.on('SIGINT', () => {
  console.log('Saving data before shutdown...');
  saveData();
  process.exit();
});

process.on('SIGTERM', () => {
  console.log('Saving data before shutdown...');
  saveData();
  process.exit();
});

// Login with your bot token
client.login('');
